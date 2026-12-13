CREATE OR REPLACE FUNCTION public.create_first_signin_workspace(p_user_id uuid, p_workspace_name text)
 RETURNS TABLE(workspace_id uuid, first_signin boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_existing_workspace_id uuid;
v_workspace_id uuid;
v_trial_expires_at timestamptz;
v_lock_key bigint;
v_now timestamptz := now();
BEGIN
IF auth.role() IS DISTINCT FROM 'service_role' AND (auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
SELECT ('x' || substr(md5(p_user_id::text), 1, 16))::bit(64)::bigint
INTO v_lock_key;

PERFORM pg_advisory_xact_lock(v_lock_key);

SELECT wm.workspace_id
INTO v_existing_workspace_id
FROM workspace_members wm
WHERE wm.user_id = p_user_id
LIMIT 1;

IF v_existing_workspace_id IS NOT NULL THEN
RETURN QUERY SELECT v_existing_workspace_id, false;
RETURN;
END IF;

v_trial_expires_at := v_now + interval '7 days';

INSERT INTO workspaces (
name, description, domain, owner_id, plan, seats,
workspace_type, is_encrypted,
subscription_status, trial_workspace_expires_at, source,
created_at, updated_at
)
VALUES (
COALESCE(NULLIF(TRIM(p_workspace_name), ''), 'My Workspace'),
'', 'general', p_user_id, 'pro', 3,
'encrypted', true,
'trialing', v_trial_expires_at, 'app',
v_now, v_now
)
RETURNING id INTO v_workspace_id;

INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
VALUES (v_workspace_id, p_user_id, 'owner', v_now);

UPDATE profiles SET onboarded = true WHERE id = p_user_id;

RETURN QUERY SELECT v_workspace_id, true;
RETURN;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_user_moderation_info(user_id_param uuid)
 RETURNS TABLE(account_status text, reason text, suspended_until timestamp with time zone, suspended_at timestamp with time zone, total_reports_against bigint, pending_reports_against bigint, total_moderation_actions bigint, last_action_date timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
IF auth.role() IS DISTINCT FROM 'service_role' AND (auth.uid() IS NULL OR (auth.uid() IS DISTINCT FROM user_id_param AND NOT EXISTS (SELECT 1 FROM public.admins WHERE id=auth.uid()))) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
RETURN QUERY
SELECT
COALESCE(uas.status, 'active')::text,
uas.reason,
uas.suspended_until,
uas.suspended_at,
(SELECT COUNT(*) FROM content_reports WHERE reported_user_id = user_id_param)::bigint,
(SELECT COUNT(*) FROM content_reports WHERE reported_user_id = user_id_param AND status = 'pending')::bigint,
(SELECT COUNT(*) FROM moderation_actions WHERE target_user_id = user_id_param)::bigint,
(SELECT MAX(created_at) FROM moderation_actions WHERE target_user_id = user_id_param)
FROM user_account_status uas
WHERE uas.user_id = user_id_param;
END;
$function$
;
REVOKE EXECUTE ON FUNCTION public.create_first_signin_workspace(uuid,text), public.get_user_moderation_info(uuid), public.get_workspace_war_room_usage(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.create_first_signin_workspace(uuid,text), public.get_user_moderation_info(uuid), public.get_workspace_war_room_usage(uuid) TO authenticated,service_role; REVOKE EXECUTE ON FUNCTION public.get_agent_conversation_history(uuid,uuid,uuid,integer), public.increment_daily_ai_usage(uuid,date), public.process_synthesis_queue() FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.get_agent_conversation_history(uuid,uuid,uuid,integer), public.increment_daily_ai_usage(uuid,date), public.process_synthesis_queue() TO service_role;
