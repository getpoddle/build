BEGIN;
CREATE FUNCTION public.enterprise_api_admin_failed_sessions()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.completed_at DESC),'[]'::jsonb) FROM (
 SELECT f.account_id,f.product_code,f.request_id,f.completed_at,c.created_at AS credited_at
 FROM (SELECT account_id,product_code,request_id,completed_at FROM public.enterprise_api_war_room_sessions WHERE status='failed'
 UNION ALL SELECT account_id,product_code,request_id,completed_at FROM public.enterprise_api_synthesis_sessions WHERE status='failed') f
 LEFT JOIN public.enterprise_api_quota_credits c USING(account_id,product_code,request_id)
 ORDER BY f.completed_at DESC LIMIT 200) s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_failed_sessions() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_failed_sessions() TO authenticated;
COMMIT;
