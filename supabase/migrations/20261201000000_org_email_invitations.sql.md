/*
 * Record of the two migrations applied for direct organization email invitations.
 * These are applied to the live database via the apply-migration tool; this file
 * documents the applied state for tests and review. Do not re-apply manually.
 *
 * 20261201000000_org_email_invitations:
 *   ALTER TABLE organization_invites ADD COLUMN delivery_status text NOT NULL DEFAULT 'pending'
 *     CHECK (delivery_status IN ('pending','sent','failed','cancelled')),
 *     ADD COLUMN delivery_attempts integer NOT NULL DEFAULT 0,
 *     ADD COLUMN last_delivery_error text, ADD COLUMN delivery_updated_at timestamptz;
 *   CREATE UNIQUE INDEX organization_invites_org_lower_email_active_idx
 *     ON organization_invites (organization_id, lower(invited_email))
 *     WHERE accepted_at IS NULL AND delivery_status <> 'cancelled';
 *   CREATE INDEX organization_invites_org_created_idx ON organization_invites (organization_id, created_at DESC);
 *   CREATE TABLE organization_invite_audit (...); -- RLS: org admins read own org via get_organization_role
 *   CREATE FUNCTION log_organization_invite_event(...); -- SECURITY DEFINER, EXECUTE to service_role only
 *
 * 20261201001000_org_invite_acceptance_hardening:
 *   CREATE OR REPLACE FUNCTION accept_organization_invite(p_token uuid):
 *   - atomic seat re-check (pg_advisory_xact_lock + members + pending invites vs licence authorized_users)
 *   - 'accepted' audit event on both fresh-join and already-member paths
 *   - all prior behaviors (email binding, expiry, reuse, already-member) preserved
 */
