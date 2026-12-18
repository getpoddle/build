CREATE OR REPLACE FUNCTION public.enterprise_api_developer_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('account_id',a.id,'company',a.legal_company_name,'products',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',e.product_code,'name',p.display_name,'monthly_limit',e.monthly_limit,'requests_per_minute',e.requests_per_minute,'consumed',coalesce(u.consumed,0),'available',p.enabled AND p.runtime_ready AND EXISTS (SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.account_id AND l.organization_id=a.organization_id AND l.contract_id=e.contract_id AND l.status='active' AND CURRENT_DATE BETWEEN l.access_start AND l.access_end))),'[]'::jsonb) FROM public.enterprise_api_entitlements e JOIN public.enterprise_api_products p ON p.code=e.product_code JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id LEFT JOIN public.enterprise_api_usage u ON u.account_id=e.account_id AND u.product_code=e.product_code AND u.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date WHERE e.account_id=a.id AND e.enabled AND e.valid_from<=now() AND e.valid_until>now() AND c.status='active' AND c.start_date<=(now() AT TIME ZONE 'UTC')::date AND c.end_date>=(now() AT TIME ZONE 'UTC')::date AND e.product_code IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis')))),'[]'::jsonb) FROM public.enterprise_api_developers d JOIN public.enterprise_accounts a ON a.id=d.account_id WHERE d.user_id=auth.uid() AND a.status='active' AND EXISTS (SELECT 1 FROM public.organizations o WHERE o.id=a.organization_id AND (o.owner_id=auth.uid() OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=o.id AND m.user_id=auth.uid()))));
END $function$;
CREATE OR REPLACE FUNCTION public.enterprise_api_developer_keys()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('account_id',k.account_id,'id',k.id,'expires_at',k.expires_at,'revoked_at',k.revoked_at,'available',EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes ss WHERE ss.key_id=k.id AND ss.account_id=a.id AND EXISTS (SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,ss.product_code))),'products',(SELECT coalesce(jsonb_agg(s.product_code),'[]'::jsonb) FROM public.enterprise_api_key_scopes s WHERE s.key_id=k.id AND s.account_id=k.account_id))),'[]'::jsonb) FROM public.enterprise_api_keys k JOIN public.enterprise_api_developers d ON d.account_id=k.account_id JOIN public.enterprise_accounts a ON a.id=k.account_id WHERE d.user_id=auth.uid() AND a.status='active' AND EXISTS (SELECT 1 FROM public.organizations o WHERE o.id=a.organization_id AND (o.owner_id=auth.uid() OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=o.id AND m.user_id=auth.uid()))));
END $function$;
CREATE OR REPLACE FUNCTION public.enterprise_api_admin_developer_access(p_account uuid, p_user uuid, p_grant boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_grant IS NULL THEN RAISE EXCEPTION 'Invalid grant'; END IF;
 IF p_grant AND NOT EXISTS (SELECT 1 FROM public.enterprise_accounts a JOIN public.organizations o ON o.id=a.organization_id WHERE a.id=p_account AND a.status='active' AND (o.owner_id=p_user OR EXISTS(SELECT 1 FROM public.organization_members m WHERE m.organization_id=o.id AND m.user_id=p_user))) THEN RAISE EXCEPTION 'User must be a member of this customer organization'; END IF;
 IF p_grant THEN INSERT INTO public.enterprise_api_developers(account_id,user_id) VALUES(p_account,p_user) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM public.enterprise_api_developers WHERE account_id=p_account AND user_id=p_user; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),CASE WHEN p_grant THEN 'developer_access_granted:' ELSE 'developer_access_revoked:' END||p_user::text);
END $function$;
CREATE FUNCTION public.enterprise_api_admin_developer_candidates(p_account uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$ BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id',u.id,'email',u.email) ORDER BY u.email),'[]'::jsonb) FROM public.enterprise_accounts a JOIN public.organizations o ON o.id=a.organization_id JOIN auth.users u ON (u.id=o.owner_id OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=o.id AND m.user_id=u.id)) WHERE a.id=p_account AND a.status='active');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_developer_candidates(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_developer_candidates(uuid) TO authenticated;