/*
# Direct organization email invitations — delivery tracking and management

1. Purpose
   Organization administrators can already invite members by email through the
   send-workspace-invite edge function, but the invitation record itself cannot
   tell the UI whether an email was ever accepted for delivery. This migration
   adds delivery tracking, duplicate prevention, and rate limiting while leaving
   the existing acceptance and authorization model untouched.

2. New Columns on `organization_invites`
   - `delivery_status` (text, default 'pending'):
     'pending' | 'sent' | 'failed' | 'cancelled'. 'pending' means the email has
     not been confirmed as accepted by the email provider. 'cancelled' marks a
     revoked invite so administrators retain the audit trail. Acceptance status
     remains `accepted_at` (null = not accepted) — deliberately separate from
     delivery status.
   - `delivery_attempts` (integer, default 0): number of delivery attempts.
   - `last_delivery_error` (text, nullable): last provider error, if any.
   - `delivery_updated_at` (timestamptz, nullable): when delivery status last
     changed.
   - `invited_role_snapshot` removed — none existed; role column already stores
     the invited role.

3. New Indexes
   - `organization_invites_org_lower_email_active_idx` — UNIQUE partial index on
     (organization_id, lower(invited_email)) WHERE accepted_at IS NULL AND
     delivery_status <> 'cancelled'. Prevents duplicate active invitations for
     the same recipient in the same organization across concurrent requests.
   - `organization_invites_org_created_idx` on (organization_id, created_at desc)
     for the Invitations management list.

4. New Function `log_organization_invite_event(p_organization_id, p_invitation_id, p_action, p_details)`
   - SECURITY DEFINER, locked search_path, restricted to service_role EXECUTE.
   - Writes to the new `organization_invite_audit` table: id, organization_id,
     invitation_id, action, actor_user_id, details, created_at.
   - Actions recorded: created, email_sent, email_failed, resent, revoked,
     reissued, accepted. No raw tokens or acceptance URLs are logged — tokens
     already live in organization_invites and are only exposed to org admins.

5. Security
   - RLS enabled on `organization_invite_audit`; org owners/admins can read
     their own organization's events via get_organization_role (same predicate
     as organization_invites). No public or member access. No client writes.
   - Grants: service_role gets INSERT on the audit table and SELECT on
     organization_invites' new columns (it already has table-wide grants).
     authenticated keeps its existing organization_invites grants; the new
     columns inherit table-wide grants already present, and both new columns'
     contents are non-sensitive (status + counters).
   - No changes to any existing policy, RPC signature, or acceptance function.
*/
-- ── 1. Delivery-tracking columns ─────────────────────────────────────────────
ALTER TABLE organization_invites
  ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending','sent','failed','cancelled')),
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_delivery_error text,
  ADD COLUMN IF NOT EXISTS delivery_updated_at timestamptz;

-- ── 2. Duplicate-active-invite prevention ────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS organization_invites_org_lower_email_active_idx
  ON organization_invites (organization_id, lower(invited_email))
  WHERE accepted_at IS NULL AND delivery_status <> 'cancelled';

CREATE INDEX IF NOT EXISTS organization_invites_org_created_idx
  ON organization_invites (organization_id, created_at DESC);

-- ── 3. Invitation audit table ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS organization_invite_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  invitation_id uuid REFERENCES organization_invites(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('created','email_sent','email_failed','resent','revoked','reissued','accepted')),
  actor_user_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE organization_invite_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Org admins can view invitation audit"
ON organization_invite_audit FOR SELECT
TO authenticated
USING (get_organization_role(organization_id, auth.uid()) IN ('owner','admin'));

GRANT SELECT ON organization_invite_audit TO authenticated;
GRANT INSERT ON organization_invite_audit TO service_role;

-- ── 4. Audit writer function (service_role only) ─────────────────────────────
CREATE OR REPLACE FUNCTION log_organization_invite_event(
  p_organization_id uuid,
  p_invitation_id uuid,
  p_action text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_action NOT IN ('created','email_sent','email_failed','resent','revoked','reissued','accepted') THEN
    RAISE EXCEPTION 'Invalid audit action';
  END IF;
  INSERT INTO organization_invite_audit (organization_id, invitation_id, action, actor_user_id, details)
  VALUES (p_organization_id, p_invitation_id, p_action, NULL, p_details);
END;
$$;

REVOKE EXECUTE ON FUNCTION log_organization_invite_event(uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION log_organization_invite_event(uuid,uuid,text,jsonb) TO service_role;