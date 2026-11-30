/*
# Enterprise invitation-based access control (revised: platform-admin provisioning)

1. Summary
   Transitions Poddle from public self-service registration to invitation-based
   access. Public registration is now blocked at the server, not just in the UI:
   the signup edge function accepts a new user only when the submitted email
   address holds a valid, unaccepted, unexpired workspace or organization
   invitation. Existing users are unaffected.

2. Function: `provision_org_member_invite` (SECURITY DEFINER, revised)
   Lets organization owners/admins — and now authorized platform admins —
   create **email-bound** organization invitations. Fixes a gap in the previous
   flow, which emailed a token that allowed anyone to create an account with
   any username; acceptance was email-bound only at accept time. The function:
   - verifies the caller is an active owner/admin of the organization OR a
     platform admin (row in the `admins` table);
   - validates the email format and normalizes it to lowercase;
   - rejects re-invites of existing members;
   - deactivates (expires) any prior pending invite for the same email + org
     (single live invite per email per organization);
   - returns the stored token for the caller to share via their email system;
     expiry is 7 days (matching the existing invite RPCs).
   Reuses the existing `organization_invites` table — no schema change.

3. New function: `provision_enterprise_organization` (SECURITY DEFINER)
   Platform-admin-only onboarding helper. Creates a customer organization
   without making the platform admin a member of it, links it to an approved
   enterprise account, and (optionally) creates the organization's first
   admin invitation in the same atomic step:
   - caller must be a platform admin (`admins` table) — checked in the body;
   - creates the organization row (caller is recorded as owner for
     referential integrity; membership is NOT created for the admin);
   - optionally links `enterprise_accounts.organization_id` to the new org;
   - optionally inserts an email-bound invitation via the same
     single-live-invite logic as `provision_org_member_invite`;
   - returns the new organization id, name, slug and invite token (null when
     no invite email was supplied).
   Explicit licence activation remains a separate, audited action
   (`provision_enterprise_licence` + `enterprise_licence_action`) — accepting
   an invitation or creating the organization never activates a licence.

4. Security changes
   - Both functions are SECURITY DEFINER with a pinned search path; EXECUTE
     granted to `authenticated` only (revoked from PUBLIC and anon). Role
     checks are inside the function bodies, not just RLS.
   - `provision_enterprise_organization` requires the platform-admin check —
     ordinary organization admins cannot call it.

5. Notes
   - `accept_organization_invite` already validates expiry + unaccepted +
     email match, so existing acceptance behaviour is unchanged.
   - The signup edge function (deployed separately) queries
     `workspace_invites` / `organization_invites` for a live invitation token
     as the registration gate.
*/

CREATE OR REPLACE FUNCTION public.provision_org_member_invite(
  p_organization_id uuid,
  p_email text,
  p_role text DEFAULT 'member'
)
RETURNS TABLE(ou_id uuid, ou_token uuid, ou_email text, ou_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_invite_id uuid;
  v_token uuid;
  v_email_lower text;
  v_is_platform_admin boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF p_role NOT IN ('member', 'admin') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  IF p_email IS NULL OR trim(p_email) = '' OR p_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'A valid email address is required';
  END IF;

  v_email_lower := lower(trim(p_email));

  SELECT EXISTS (SELECT 1 FROM admins WHERE admins.id = v_uid) INTO v_is_platform_admin;

  -- Caller must be a platform admin or an active owner/admin of this organization.
  IF v_is_platform_admin THEN
    v_role := 'admin';
  ELSE
    SELECT m.role INTO v_role
    FROM organization_members AS m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = v_uid
      AND m.role IN ('owner', 'admin')
    LIMIT 1;

    IF v_role IS NULL THEN
      RAISE EXCEPTION 'Only organization owners and admins can invite members';
    END IF;
  END IF;

  -- Existing members cannot be re-invited.
  IF EXISTS (
    SELECT 1
    FROM organization_members AS m
    JOIN profiles AS pr ON pr.id = m.user_id
    WHERE m.organization_id = p_organization_id
      AND lower(pr.email) = v_email_lower
  ) THEN
    RAISE EXCEPTION 'This person is already a member of the organization';
  END IF;

  -- Single live invite per email per organization: expire prior pending ones.
  UPDATE organization_invites AS oi
  SET expires_at = now()
  WHERE oi.organization_id = p_organization_id
    AND lower(oi.invited_email) = v_email_lower
    AND oi.accepted_at IS NULL
    AND oi.expires_at > now();

  INSERT INTO organization_invites (organization_id, invited_email, token, invited_by, role, expires_at)
  VALUES (p_organization_id, v_email_lower, gen_random_uuid(), v_uid, p_role, now() + interval '7 days')
  RETURNING organization_invites.id, organization_invites.token INTO v_invite_id, v_token;

  RETURN QUERY
  SELECT inv.id, inv.token, inv.invited_email, inv.expires_at
  FROM organization_invites AS inv WHERE inv.id = v_invite_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.provision_enterprise_organization(
  p_name text,
  p_account_id uuid DEFAULT NULL,
  p_admin_email text DEFAULT NULL,
  p_admin_role text DEFAULT 'admin'
)
RETURNS TABLE(po_id uuid, po_name text, po_slug text, po_invite_token uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_base_slug text;
  v_slug text;
  v_suffix text;
  v_attempt int := 0;
  v_email_lower text;
  v_token uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  -- Platform admins only.
  IF NOT EXISTS (SELECT 1 FROM admins WHERE admins.id = v_uid) THEN
    RAISE EXCEPTION 'Not authorized: platform administrator access required';
  END IF;

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Organization name cannot be empty';
  END IF;

  IF p_admin_role NOT IN ('member', 'admin') THEN
    RAISE EXCEPTION 'Invalid invite role';
  END IF;

  IF p_admin_email IS NOT NULL AND trim(p_admin_email) <> '' THEN
    IF p_admin_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
      RAISE EXCEPTION 'A valid email address is required';
    END IF;
    v_email_lower := lower(trim(p_admin_email));
  END IF;

  -- Unique slug generation (same scheme as create_organization).
  v_base_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := trim(both '-' from v_base_slug);
  IF v_base_slug = '' THEN
    v_base_slug := 'org';
  END IF;

  v_slug := v_base_slug;

  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM organizations o WHERE o.slug = v_slug);
    v_attempt := v_attempt + 1;
    IF v_attempt > 10 THEN
      RAISE EXCEPTION 'Could not generate a unique organization slug, please try a different name';
    END IF;
    v_suffix := substr(md5(random()::text), 1, 5);
    v_slug := v_base_slug || '-' || v_suffix;
  END LOOP;

  -- No organization_members row is created for the platform admin.
  INSERT INTO organizations (name, slug, owner_id)
  VALUES (trim(p_name), v_slug, v_uid)
  RETURNING organizations.id INTO v_org_id;

  -- Link the approved enterprise account to this organization, if given.
  IF p_account_id IS NOT NULL THEN
    UPDATE enterprise_accounts
    SET organization_id = v_org_id,
        updated_at = now()
    WHERE id = p_account_id;
  END IF;

  -- Optionally create the first email-bound invitation for the org owner/admin.
  IF v_email_lower IS NOT NULL THEN
    INSERT INTO organization_invites (organization_id, invited_email, token, invited_by, role, expires_at)
    VALUES (v_org_id, v_email_lower, gen_random_uuid(), v_uid, p_admin_role, now() + interval '7 days')
    RETURNING organization_invites.token INTO v_token;
  END IF;

  RETURN QUERY
  SELECT o.id, o.name, o.slug, v_token
  FROM organizations AS o
  WHERE o.id = v_org_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.provision_org_member_invite(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_org_member_invite(uuid, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.provision_enterprise_organization(text, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_enterprise_organization(text, uuid, text, text) TO authenticated;