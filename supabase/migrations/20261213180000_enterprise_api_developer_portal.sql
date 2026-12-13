BEGIN;
CREATE TABLE public.enterprise_api_developers(account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE CASCADE,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(account_id,user_id));
ALTER TABLE public.enterprise_api_developers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_developers FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.enterprise_api_admin_developer_access(p_account uuid,p_user uuid,p_grant boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_grant IS NULL THEN RAISE EXCEPTION 'Invalid grant'; END IF;
 IF p_grant THEN INSERT INTO public.enterprise_api_developers(account_id,user_id) VALUES(p_account,p_user) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM public.enterprise_api_developers WHERE account_id=p_account AND user_id=p_user; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),CASE WHEN p_grant THEN 'developer_access_granted:' ELSE 'developer_access_revoked:' END||p_user::text);
END $$;
CREATE FUNCTION public.enterprise_api_developer_snapshot() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('account_id',a.id,'company',a.legal_company_name,'products',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',e.product_code,'name',p.display_name,'monthly_limit',e.monthly_limit,'requests_per_minute',e.requests_per_minute,'consumed',coalesce(u.consumed,0),'available',p.enabled AND p.runtime_ready)),'[]'::jsonb) FROM public.enterprise_api_entitlements e JOIN public.enterprise_api_products p ON p.code=e.product_code JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id LEFT JOIN public.enterprise_api_usage u ON u.account_id=e.account_id AND u.product_code=e.product_code AND u.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date WHERE e.account_id=a.id AND e.enabled AND e.valid_from<=now() AND e.valid_until>now() AND c.status='active' AND c.start_date<=(now() AT TIME ZONE 'UTC')::date AND c.end_date>=(now() AT TIME ZONE 'UTC')::date AND e.product_code<>'war_room_synthesis'))),'[]'::jsonb) FROM public.enterprise_api_developers d JOIN public.enterprise_accounts a ON a.id=d.account_id WHERE d.user_id=auth.uid() AND a.status='active');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_developer_access(uuid,uuid,boolean),public.enterprise_api_developer_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_developer_access(uuid,uuid,boolean),public.enterprise_api_developer_snapshot() TO authenticated;
COMMIT;
