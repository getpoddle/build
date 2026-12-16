-- Keep the notification constraint compatible with the invitation acceptance trigger.
DO $fix$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.notifications'::regclass AND conname='notifications_type_check' AND pg_get_constraintdef(oid) LIKE '%organization_invite_accepted%') THEN
ALTER TABLE public.notifications DROP CONSTRAINT notifications_type_check, ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY['message','reaction','comment','pod_invite','follow','mention','referral','forecast_resolved','workspace_invite_accepted','workspace_team_message','workspace_team_mention','account_deletion_requested','account_restored','approval_requested','approval_resubmitted','approval_approved','approval_rejected','approval_changes_requested','enterprise_usage_alert','enterprise_infrastructure_alert','organization_invite_accepted']::text[]));
END IF;
END $fix$;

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
IF v_user_email IS NULL THEN RETURN jsonb_build_object('error', 'Verified email required'); END IF;

-- Serialize with invitation provisioning and all other acceptances for this organization.
PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || (SELECT organization_id::text FROM organization_invites WHERE token=p_token)));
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
WHERE oi.organization_id = v_invite.organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now() AND oi.delivery_status IS DISTINCT FROM 'cancelled'
) seats;
-- The pending invitation already reserves the seat being converted.
IF v_seat_used > v_seat_max THEN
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

CREATE OR REPLACE FUNCTION public.provision_org_member_invite(p_organization_id uuid, p_email text, p_role text DEFAULT 'member'::text)
 RETURNS TABLE(ou_id uuid, ou_token uuid, ou_email text, ou_expires_at timestamp with time zone)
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
v_ent jsonb;
v_seat_max integer;
v_seat_used integer;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'Not signed in';
END IF;

IF p_role IS NULL OR p_role NOT IN ('member', 'admin') THEN
RAISE EXCEPTION 'Invalid role';
END IF;

IF p_email IS NULL OR length(trim(p_email)) > 254 OR trim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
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
IF p_role = 'admin' AND v_role <> 'owner' THEN RAISE EXCEPTION 'Only organization owners can invite admins'; END IF;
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

-- Enterprise seat limit: members + pending invitations must stay within
-- the licensed capacity. Skipped for organizations without a licence.
PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || p_organization_id::text));
v_ent := public._enterprise_entitlement_core(p_organization_id);
IF (v_ent ->> 'in_grace')::boolean THEN
RAISE EXCEPTION 'New member invitations are paused during the licence grace period. Contact Enterprise Sales to renew.';
END IF;
v_seat_max := (v_ent ->> 'authorized_users')::integer;
IF v_seat_max IS NOT NULL THEN
PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || p_organization_id::text));
SELECT count(*) INTO v_seat_used
FROM (
SELECT 1 FROM organization_members m WHERE m.organization_id = p_organization_id
UNION ALL
SELECT 1 FROM organization_invites oi
WHERE oi.organization_id = p_organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now() AND oi.delivery_status IS DISTINCT FROM 'cancelled' AND lower(oi.invited_email) <> v_email_lower
) seats;
IF v_seat_used >= v_seat_max THEN
RAISE EXCEPTION 'The organization has reached its licensed capacity of % users. Contact Enterprise Sales to add seats.', v_seat_max;
END IF;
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
$function$
;