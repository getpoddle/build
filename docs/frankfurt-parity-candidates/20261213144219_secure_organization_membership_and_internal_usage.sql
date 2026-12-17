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

SELECT email INTO v_user_email FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL;
IF v_user_email IS NULL THEN RETURN jsonb_build_object('error','Verified email required'); END IF;

SELECT * INTO v_invite
FROM organization_invites
WHERE token = p_token
AND expires_at > now()
AND accepted_at IS NULL
AND delivery_status IS DISTINCT FROM 'cancelled'
FOR UPDATE;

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
$function$
;
CREATE OR REPLACE FUNCTION public.remove_organization_member(p_organization_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_target_role text;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'Not signed in';
END IF;

IF get_organization_role(p_organization_id, v_uid) IS DISTINCT FROM 'owner' THEN
RAISE EXCEPTION 'Only the organization owner can remove members';
END IF;

SELECT role INTO v_target_role
FROM organization_members
WHERE organization_id = p_organization_id AND user_id = p_user_id;

IF v_target_role = 'owner' THEN
RAISE EXCEPTION 'Cannot remove the organization owner';
END IF;

DELETE FROM organization_members
WHERE organization_id = p_organization_id AND user_id = p_user_id;
END;
$function$
;
REVOKE EXECUTE ON FUNCTION public.consume_war_room_session(uuid,text), public.log_organization_invite_event(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.consume_war_room_session(uuid,text), public.log_organization_invite_event(uuid,uuid,text,jsonb) TO service_role;
