BEGIN;
CREATE OR REPLACE FUNCTION public.enterprise_licence_action(p_licence_id uuid, p_action text, p_months integer DEFAULT NULL::integer, p_new_authorized_users integer DEFAULT NULL::integer, p_new_max_workspaces integer DEFAULT NULL::integer, p_new_max_departments integer DEFAULT NULL::integer, p_new_ai_session_limit integer DEFAULT NULL::integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_licence enterprise_licences%ROWTYPE;
v_new_status text;
v_new_end date;
BEGIN
IF NOT EXISTS (SELECT 1 FROM admins WHERE admins.id = auth.uid()) THEN
RAISE EXCEPTION 'Not authorized';
END IF;

SELECT * INTO v_licence FROM enterprise_licences WHERE id = p_licence_id FOR UPDATE;
IF v_licence.id IS NULL THEN
RAISE EXCEPTION 'Licence not found';
END IF;

CASE p_action
WHEN 'activate' THEN
IF v_licence.status NOT IN ('pending_activation') THEN
RAISE EXCEPTION 'Licence cannot be activated from status %', v_licence.status;
END IF;
v_new_status := 'active';
UPDATE enterprise_licences
SET status = 'active', activated_at = now(), updated_at = now()
WHERE id = p_licence_id;
WHEN 'suspend' THEN
IF v_licence.status <> 'active' THEN
RAISE EXCEPTION 'Only active licences can be suspended';
END IF;
v_new_status := 'suspended';
UPDATE enterprise_licences
SET status = 'suspended', suspended_at = now(), updated_at = now()
WHERE id = p_licence_id;
WHEN 'reactivate' THEN
IF v_licence.status <> 'suspended' THEN
RAISE EXCEPTION 'Licence cannot be reactivated from status %', v_licence.status;
END IF;
IF v_licence.access_end IS NOT NULL AND v_licence.access_end < CURRENT_DATE THEN
RAISE EXCEPTION 'Expired licence must be renewed';
END IF;
v_new_status := 'active';
UPDATE enterprise_licences
SET status = 'active', suspended_at = NULL, updated_at = now()
WHERE id = p_licence_id;
WHEN 'renew' THEN
IF v_licence.status NOT IN ('active','expired','suspended') THEN
RAISE EXCEPTION 'Licence cannot be renewed from status %', v_licence.status;
END IF;
IF p_months IS NULL OR p_months < 1 OR p_months > 60 THEN
RAISE EXCEPTION 'Renewal period must be between 1 and 60 months';
END IF;
v_new_end := COALESCE(
GREATEST(v_licence.access_end, CURRENT_DATE),
CURRENT_DATE
) + (p_months || ' months')::interval;
v_new_status := 'active';
UPDATE enterprise_licences
SET status = 'active', access_end = v_new_end, suspended_at = NULL, updated_at = now()
WHERE id = p_licence_id;
WHEN 'expand' THEN
IF v_licence.status NOT IN ('active','suspended','pending_activation') THEN
RAISE EXCEPTION 'Licence cannot be expanded from status %', v_licence.status;
END IF;
v_new_status := v_licence.status;
UPDATE enterprise_licences
SET authorized_users = COALESCE(p_new_authorized_users, authorized_users),
max_workspaces = COALESCE(p_new_max_workspaces, max_workspaces),
max_departments = COALESCE(p_new_max_departments, max_departments),
ai_session_limit = COALESCE(p_new_ai_session_limit, ai_session_limit),
licence_type = v_licence.licence_type,
updated_at = now()
WHERE id = p_licence_id;
WHEN 'terminate' THEN
IF v_licence.status IN ('terminated') THEN
RAISE EXCEPTION 'Licence is already terminated';
END IF;
v_new_status := 'terminated';
UPDATE enterprise_licences
SET status = 'terminated', terminated_at = now(), updated_at = now()
WHERE id = p_licence_id;
ELSE
RAISE EXCEPTION 'Unknown licence action';
END CASE;

INSERT INTO enterprise_commercial_audit (entity_type, entity_id, account_id, admin_id, action, details)
VALUES ('licence_action', p_licence_id, v_licence.account_id, auth.uid(), 'licence_' || p_action,
jsonb_build_object(
'previous_status', v_licence.status,
'new_status', v_new_status,
'months', p_months,
'new_authorized_users', p_new_authorized_users,
'new_max_workspaces', p_new_max_workspaces,
'new_max_departments', p_new_max_departments,
'new_ai_session_limit', p_new_ai_session_limit
));

RETURN v_new_status;
END;
$function$
;
REVOKE EXECUTE ON FUNCTION public.enterprise_licence_action(uuid,text,integer,integer,integer,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.enterprise_licence_action(uuid,text,integer,integer,integer,integer,integer) TO authenticated,service_role;
ROLLBACK;
