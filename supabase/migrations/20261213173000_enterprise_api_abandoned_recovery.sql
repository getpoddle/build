BEGIN;
CREATE FUNCTION public.enterprise_api_admin_recover_abandoned()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 WITH recovered AS (
 UPDATE public.enterprise_api_war_room_sessions SET status='failed',completed_at=now()
 WHERE id IN (SELECT id FROM public.enterprise_api_war_room_sessions WHERE status='running' AND created_at<now()-interval '30 minutes' ORDER BY created_at LIMIT 200 FOR UPDATE SKIP LOCKED)
 AND status='running' RETURNING account_id,request_id
 ), logged AS (
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action)
 SELECT account_id,auth.uid(),'abandoned_session_recovered:'||request_id::text FROM recovered RETURNING id
 ) SELECT count(*)::integer INTO n FROM logged;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_recover_abandoned() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_recover_abandoned() TO authenticated;
COMMIT;
