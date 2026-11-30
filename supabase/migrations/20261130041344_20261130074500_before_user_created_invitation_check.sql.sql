/*
# Before User Created auth hook: invitation-only registration gate

1. Purpose
   Poddle is available through enterprise licensing and authorized pilot
   programmes only. This migration adds a PostgreSQL authentication hook that
   Supabase Auth calls immediately BEFORE a new user row is created. It runs at
   the GoTrue layer, so it covers every account-creation path — email/password
   registration, Google OAuth, Microsoft (Azure) OAuth, magic links, and any
   other supported method — closing the OAuth path that the existing
   `signup-user` edge function gate cannot reach. Existing (already-registered)
   users are never affected: the hook only fires when a NEW user is about to be
   created, so sign-in, password recovery, account linking and existing
   customer access are untouched.

2. New Function
   - `public.before_user_created_invitation_check(event jsonb) RETURNS jsonb`
     - Reads the email of the user about to be created from
       `event->'user'->>'email'`.
     - ALLOWS creation (`{}`) when:
       a) a user with that email already exists (new auth identities on an
          existing account — e.g. OAuth linking — must keep working), or
       b) the email matches a LIVE invitation in `workspace_invites` or
          `organization_invites`: pending (`accepted_at IS NULL`), unexpired
          (`expires_at > now()`), case-insensitive and whitespace-trimmed
          comparison — identical semantics to the existing `signup-user` gate
          and the `isInviteUsable` / `emailMatchesInvite` helpers.
     - REJECTS creation otherwise with a 403 and a professional message
       explaining that Poddle is available by invitation.
   - The hook NEVER mutates data: it does not consume (mark accepted) any
     invitation, does not create workspaces, organization memberships or
     licences, and does not trust user-supplied metadata. Invitation
     consumption and membership provisioning continue to happen separately,
     after identity verification, exactly as today.
   - Note on revocation: neither invite table has a dedicated "revoked"
     column; revocation is modeled by expiry (`expires_at`), and re-inviting
     expires prior pending invitations. The expiry check therefore IS the
     revocation check, matching the deployed edge-function gate.

3. Security Changes
   - Grants EXECUTE on the function to `supabase_auth_admin` only — the role
     Supabase Auth runs hooks as.
   - Revokes EXECUTE from PUBLIC, `anon` and `authenticated`, so the function
     cannot be probed from the Data API or client code.
   - `SECURITY DEFINER` with a pinned `search_path` so the check reads
     invitation rows regardless of RLS (invitations are readable by org
     admins only) without exposing them to callers, and so no caller
     `search_path` can redirect it.
   - A malformed event or missing email REJECTS creation (fail closed).
   - RLS on `workspace_invites` / `organization_invites` is unchanged.
*/

CREATE OR REPLACE FUNCTION public.before_user_created_invitation_check(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text;
  v_invitation_count integer;
  v_reject jsonb := jsonb_build_object(
    'error',
    jsonb_build_object(
      'http_code', 403,
      'message', 'Poddle is available by invitation only. Access requires an invitation from your organization or an authorized Poddle pilot or enterprise programme. If you have received an invitation, please use the link provided. To learn more, contact your account manager or book a demonstration at calendly.com/olu-poddleme/30min.'
    )
  );
BEGIN
  -- Extract the email of the user about to be created. A missing or blank
  -- email is treated as not invited: fail closed.
  v_email := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
  IF v_email IS NULL OR v_email = '' THEN
    RETURN v_reject;
  END IF;

  -- Existing users pass: they are signing in or linking a new identity, and
  -- the hook only ever gates creation of a NEW account.
  IF EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = v_email) THEN
    RETURN '{}'::jsonb;
  END IF;

  -- Otherwise require a live invitation: pending (not yet accepted),
  -- unexpired, case-insensitive email match. This mirrors the existing
  -- `signup-user` edge-function gate. Revocation is modeled by expiry.
  SELECT count(*) INTO v_invitation_count
  FROM (
    SELECT 1 FROM public.organization_invites oi
    WHERE lower(btrim(oi.invited_email)) = v_email
      AND oi.accepted_at IS NULL
      AND oi.expires_at > now()
    UNION ALL
    SELECT 1 FROM public.workspace_invites wi
    WHERE lower(btrim(wi.invited_email)) = v_email
      AND wi.accepted_at IS NULL
      AND wi.expires_at > now()
  ) live_invitations;

  IF v_invitation_count > 0 THEN
    RETURN '{}'::jsonb;
  END IF;

  RETURN v_reject;
END;
$$;

-- Only Supabase Auth (the `supabase_auth_admin` role) may execute this hook.
GRANT EXECUTE ON FUNCTION public.before_user_created_invitation_check(jsonb) TO supabase_auth_admin;
REVOKE EXECUTE ON FUNCTION public.before_user_created_invitation_check(jsonb) FROM PUBLIC, anon, authenticated;