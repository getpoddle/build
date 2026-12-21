CREATE OR REPLACE FUNCTION public.accept_organization_invite(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_user_email text;
v_invite record;
v_ent jsonb;
v_seat_max integer;
v_seat_used integer;
v_owner uuid;
v_effective_role text;
v_handover boolean := false;
BEGIN
IF v_uid IS NULL THEN
RETURN jsonb_build_object('error', 'Not signed in');
END IF;

SELECT email INTO v_user_email FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL;
IF v_user_email IS NULL THEN RETURN jsonb_build_object('error', 'Verified email required'); END IF;

-- Serialize with invitation provisioning and all other acceptances for this organization.
PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || (SELECT organization_id::text FROM public.organization_invites WHERE token=p_token)));
SELECT * INTO v_invite
FROM public.organization_invites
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

-- Lock the resource and distinguish empty platform-provisioned organizations
-- from established customer organizations. Never hand over an established owner.
SELECT owner_id INTO v_owner FROM public.organizations WHERE id=v_invite.organization_id FOR UPDATE;
IF NOT FOUND THEN RETURN jsonb_build_object('error','Organization unavailable'); END IF;

IF EXISTS (
SELECT 1 FROM public.organization_members
WHERE organization_id = v_invite.organization_id AND user_id = v_uid
) THEN
UPDATE public.organization_invites SET accepted_at = now() WHERE id = v_invite.id;
INSERT INTO public.organization_invite_audit (organization_id, invitation_id, action, actor_user_id, details)
VALUES (v_invite.organization_id, v_invite.id, 'accepted', v_uid, jsonb_build_object('already_member', true));
RETURN jsonb_build_object('already_member', true, 'organization_id', v_invite.organization_id);
END IF;

v_effective_role := v_invite.role;
IF NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id=v_invite.organization_id) THEN
  -- The only eligible bootstrap recipient is the sole current admin invite
  -- authorized by a platform admin, for an empty organization whose recorded
  -- owner is also a platform admin. Ambiguous invitations require intervention.
  IF v_invite.role <> 'admin'
    OR NOT EXISTS (SELECT 1 FROM public.admins WHERE id=v_owner)
    OR NOT EXISTS (SELECT 1 FROM public.admins WHERE id=v_invite.invited_by)
    OR EXISTS (SELECT 1 FROM public.organization_invites WHERE organization_id=v_invite.organization_id AND accepted_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.workspaces WHERE organization_id=v_invite.organization_id)
    OR EXISTS (SELECT 1 FROM public.decision_approvals WHERE organization_id=v_invite.organization_id)
    OR (SELECT count(*) FROM public.organization_invites i WHERE i.organization_id=v_invite.organization_id AND i.role='admin' AND i.accepted_at IS NULL AND i.expires_at>now() AND i.delivery_status IS DISTINCT FROM 'cancelled') <> 1
  THEN
    RETURN jsonb_build_object('error','Organization onboarding requires one designated administrator invitation');
  END IF;
  v_handover := true;
  v_effective_role := 'owner';
ELSE
  IF NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id=v_invite.organization_id AND user_id=v_owner AND role='owner')
    OR EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id=v_invite.organization_id AND role='owner' AND user_id<>v_owner)
    OR v_invite.role NOT IN ('admin','member')
  THEN
    RETURN jsonb_build_object('error','Organization ownership requires administrator review');
  END IF;
END IF;

-- Entitlement re-check at acceptance: concurrent acceptances cannot bypass seats.
v_ent := public._enterprise_entitlement_core(v_invite.organization_id);
v_seat_max := (v_ent ->> 'authorized_users')::integer;
IF v_seat_max IS NOT NULL THEN
PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || v_invite.organization_id::text));
SELECT count(*) INTO v_seat_used
FROM (
SELECT 1 FROM public.organization_members m WHERE m.organization_id = v_invite.organization_id
UNION ALL
SELECT 1 FROM public.organization_invites oi
WHERE oi.organization_id = v_invite.organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now() AND oi.delivery_status IS DISTINCT FROM 'cancelled'
) seats;
-- The pending invitation already reserves the seat being converted.
IF v_seat_used > v_seat_max THEN
RETURN jsonb_build_object('error', 'Organization seat limit reached');
END IF;
END IF;

IF v_handover THEN
  UPDATE public.organizations SET owner_id=v_uid, updated_at=now() WHERE id=v_invite.organization_id AND owner_id=v_owner;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization ownership changed'; END IF;
END IF;

INSERT INTO public.organization_members (organization_id, user_id, role)
VALUES (v_invite.organization_id, v_uid, v_effective_role);

UPDATE public.organization_invites SET accepted_at = now() WHERE id = v_invite.id;

INSERT INTO public.organization_invite_audit (organization_id, invitation_id, action, actor_user_id, details)
VALUES (v_invite.organization_id, v_invite.id, 'accepted', v_uid, jsonb_build_object('effective_role',v_effective_role,'initial_owner_handover',v_handover));

RETURN jsonb_build_object('organization_id', v_invite.organization_id,'role',v_effective_role);
END;
$function$
;
REVOKE EXECUTE ON FUNCTION public.accept_organization_invite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_organization_invite(uuid) TO authenticated, service_role;
