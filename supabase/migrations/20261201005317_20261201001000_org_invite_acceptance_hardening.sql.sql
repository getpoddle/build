/*
# Invitation acceptance — seat re-check and acceptance audit

1. Purpose
   Two additions to the organization invitation acceptance function. Both are
   required by the direct-email-invitations security controls:
   a) Entitlement checks must be repeated at acceptance time, so that concurrent
      acceptances cannot exceed the licensed seat count.
   b) Acceptance must be recorded in the organization invitation audit trail.

2. Modified Function `accept_organization_invite(p_token uuid)`
   - Same signature, same return shapes, same existing behaviors preserved:
     email-bound acceptance, already-member handling, expiry and reuse checks.
   - NEW: before inserting a new member, the enterprise seat limit is re-checked
     atomically (advisory lock + members + pending-invite count vs. the licence's
     authorized_users). Only applies when the licence defines an authorized_users
     limit; organizations without a limit are unaffected. On limit, returns
     {'error': 'Organization seat limit reached'} instead of inserting.
   - NEW: writes an 'accepted' event to organization_invite_audit on both the
     fresh-join and already-member paths. actor_user_id comes from auth.uid().
   - No raw tokens or acceptance URLs are written to the audit table.

3. Security
   - Function stays SECURITY DEFINER with a locked search_path.
   - No grants or policies change; the function's EXECUTE set is unchanged.
*/
CREATE OR REPLACE FUNCTION public.accept_organization_invite(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_user_email text;
v_invite record;
v_ent jsonb;
v_seat_max integer;
v_seat_used integer;
BEGIN
IF v_uid IS NULL THEN
RETURN jsonb_build_object('error', 'Not signed in');
END IF;

SELECT email INTO v_user_email FROM profiles WHERE id = v_uid;

SELECT * INTO v_invite
FROM organization_invites
WHERE token = p_token
AND expires_at > now()
AND accepted_at IS NULL;

IF v_invite IS NULL THEN
RETURN jsonb_build_object('error', 'Invalid or expired invite');
END IF;

IF lower(v_user_email) IS DISTINCT FROM lower(v_invite.invited_email) THEN
RETURN jsonb_build_object('error', 'This invite was sent to a different email address');
END IF;

IF EXISTS (
SELECT 1 FROM organization_members
WHERE organization_id = v_invite.organization_id AND user_id = v_uid
) THEN
UPDATE organization_invites SET accepted_at = now() WHERE id = v_invite.id;
INSERT INTO organization_invite_audit (organization_id, invitation_id, action, actor_user_id, details)
VALUES (v_invite.organization_id, v_invite.id, 'accepted', v_uid, jsonb_build_object('already_member', true));
RETURN jsonb_build_object('already_member', true, 'organization_id', v_invite.organization_id);
END IF;

-- Entitlement re-check at acceptance: concurrent acceptances cannot bypass seats.
v_ent := public._enterprise_entitlement_core(v_invite.organization_id);
v_seat_max := (v_ent ->> 'authorized_users')::integer;
IF v_seat_max IS NOT NULL THEN
PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || v_invite.organization_id::text));
SELECT count(*) INTO v_seat_used
FROM (
SELECT 1 FROM organization_members m WHERE m.organization_id = v_invite.organization_id
UNION ALL
SELECT 1 FROM organization_invites oi
WHERE oi.organization_id = v_invite.organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now()
) seats;
IF v_seat_used >= v_seat_max THEN
RETURN jsonb_build_object('error', 'Organization seat limit reached');
END IF;
END IF;

INSERT INTO organization_members (organization_id, user_id, role)
VALUES (v_invite.organization_id, v_uid, v_invite.role);

UPDATE organization_invites SET accepted_at = now() WHERE id = v_invite.id;

INSERT INTO organization_invite_audit (organization_id, invitation_id, action, actor_user_id, details)
VALUES (v_invite.organization_id, v_invite.id, 'accepted', v_uid, '{}'::jsonb);

RETURN jsonb_build_object('organization_id', v_invite.organization_id);
END;
$function$;
