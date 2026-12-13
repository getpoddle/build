BEGIN;
CREATE FUNCTION public.enterprise_api_admin_execution_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) FROM (
 SELECT r.account_id,r.product_code,count(*) AS reserved,
 count(*) FILTER(WHERE w.status='completed') AS completed,
 count(*) FILTER(WHERE w.status='failed') AS failed,
 count(*) FILTER(WHERE w.status='running') AS running,
 count(*) FILTER(WHERE w.id IS NULL) AS missing_session,
 count(*) FILTER(WHERE c.request_id IS NOT NULL) AS credited,
 avg(extract(epoch FROM (w.completed_at-w.created_at))) FILTER(WHERE w.status='completed') AS mean_completed_seconds
 FROM public.enterprise_api_requests r
 LEFT JOIN public.enterprise_api_war_room_sessions w ON w.account_id=r.account_id AND w.product_code=r.product_code AND w.request_id=r.request_id
 LEFT JOIN public.enterprise_api_quota_credits c ON c.account_id=r.account_id AND c.product_code=r.product_code AND c.request_id=r.request_id
 WHERE r.product_code='war_room' AND r.created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
 GROUP BY r.account_id,r.product_code) s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_execution_summary() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_execution_summary() TO authenticated;
COMMIT;
