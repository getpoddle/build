CREATE OR REPLACE FUNCTION public.enterprise_api_read_access(p_digest text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('status','ok','account_id',e.id,'organization_name',e.legal_company_name,'credential_expires_at',k.expires_at,'usage_month',date_trunc('month',now() AT TIME ZONE 'UTC')::date,
 'capabilities',coalesce((SELECT jsonb_agg(jsonb_build_object('code',p.code,'name',p.display_name,'monthly_limit',en.monthly_limit,'consumed',coalesce(u.consumed,0),'remaining',greatest(en.monthly_limit-coalesce(u.consumed,0),0),'requests_per_minute',en.requests_per_minute,'valid_until',en.valid_until) ORDER BY p.display_name)
 FROM public.enterprise_api_key_scopes sc JOIN public.enterprise_api_products p ON p.code=sc.product_code JOIN public.enterprise_api_entitlements en ON en.account_id=sc.account_id AND en.product_code=sc.product_code
 CROSS JOIN LATERAL public.enterprise_api_authorize(p_digest,p.code) a
 LEFT JOIN public.enterprise_api_usage u ON u.account_id=a.account_id AND u.product_code=p.code AND u.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date
 WHERE sc.key_id=k.id AND sc.account_id=e.id AND a.account_id=e.id AND a.key_id=k.id),'[]'::jsonb))
 FROM public.enterprise_api_keys k JOIN public.enterprise_accounts e ON e.id=k.account_id
 WHERE current_user='service_role' AND k.key_digest=p_digest AND k.revoked_at IS NULL AND k.expires_at>now() AND e.status='active' AND e.organization_id IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes sc CROSS JOIN LATERAL public.enterprise_api_authorize(p_digest,sc.product_code) a WHERE sc.key_id=k.id AND a.key_id=k.id AND a.account_id=e.id);
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_access(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_access(text) TO service_role;