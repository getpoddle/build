/*
# Invitation revocation audit trigger

1. Purpose
   Revoking a pending invitation is performed by organization admins through a
   row update (delivery_status set to 'cancelled'). This trigger records that
   action in organization_invite_audit so revocations appear in the audit trail
   alongside created/sent/failed/accepted events.

2. New Function `audit_organization_invite_change()`
   - SECURITY DEFINER, locked search_path, trigger function only.
   - On UPDATE of organization_invites: writes a 'revoked' event when
     delivery_status transitions to 'cancelled' (actor from auth.uid()).
   - No tokens or URLs logged.

3. New Trigger `organization_invites_audit_trigger`
   - BEFORE UPDATE ON organization_invites FOR EACH ROW.
   - No changes to grants, policies, or any RPC.
*/
CREATE OR REPLACE FUNCTION audit_organization_invite_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
IF OLD.delivery_status IS DISTINCT FROM NEW.delivery_status
AND NEW.delivery_status = 'cancelled' THEN
INSERT INTO organization_invite_audit (organization_id, invitation_id, action, actor_user_id, details)
VALUES (NEW.organization_id, NEW.id, 'revoked', auth.uid(), jsonb_build_object('email', NEW.invited_email));
END IF;
RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organization_invites_audit_trigger ON organization_invites;
CREATE TRIGGER organization_invites_audit_trigger
BEFORE UPDATE ON organization_invites
FOR EACH ROW EXECUTE FUNCTION audit_organization_invite_change();