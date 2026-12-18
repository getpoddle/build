CREATE OR REPLACE FUNCTION public.enterprise_api_authorize(p_digest text, p_product text)
 RETURNS TABLE(account_id uuid, key_id uuid, monthly_limit bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT k.account_id,k.id,e.monthly_limit
 FROM public.enterprise_api_keys k
 JOIN public.enterprise_api_key_scopes s ON s.key_id=k.id AND s.account_id=k.account_id
 JOIN public.enterprise_api_entitlements e ON e.account_id=s.account_id AND e.product_code=s.product_code
 JOIN public.enterprise_api_products p ON p.code=e.product_code
 JOIN public.enterprise_accounts a ON a.id=k.account_id
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id
 WHERE k.key_digest=p_digest AND s.product_code=p_product
 AND k.revoked_at IS NULL AND k.expires_at>now()
 AND e.enabled AND p.enabled AND p.runtime_ready AND e.valid_from<=now() AND e.valid_until>now()
 AND a.status='active' AND c.status='active'
 AND c.start_date IS NOT NULL AND c.start_date <= (now() AT TIME ZONE 'UTC')::date
 AND c.end_date IS NOT NULL AND c.end_date >= (now() AT TIME ZONE 'UTC')::date
 AND EXISTS (SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.account_id AND l.organization_id=a.organization_id AND l.contract_id=e.contract_id AND l.status='active' AND l.access_start <= (now() AT TIME ZONE 'UTC')::date AND l.access_end >= (now() AT TIME ZONE 'UTC')::date);
$function$;
CREATE OR REPLACE FUNCTION public.enterprise_api_issue_key(p_account uuid, p_digest text, p_expires timestamp with time zone, p_products text[], p_rotate uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid := auth.uid(); v_key uuid; v_old uuid;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=v_actor) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_expires IS NULL OR p_expires<=now() OR p_expires>now()+interval '365 days'
 OR p_products IS NULL OR cardinality(p_products)=0 OR array_position(p_products,NULL) IS NOT NULL OR EXISTS (SELECT 1 FROM unnest(p_products) x WHERE x NOT IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis')) THEN
 RAISE EXCEPTION 'Invalid credential parameters'; END IF;
 PERFORM 1 FROM public.enterprise_accounts WHERE id=p_account AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_products) AS x(code) WHERE NOT EXISTS(
 SELECT 1 FROM public.enterprise_api_entitlements e JOIN public.enterprise_api_products p ON p.code=e.product_code
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id JOIN public.enterprise_accounts a ON a.id=e.account_id
 WHERE e.account_id=p_account AND e.product_code=x.code AND e.enabled AND p.enabled AND p.runtime_ready AND p_expires<=e.valid_until
 AND e.valid_from<=now() AND e.valid_until>now() AND c.status='active'
 AND c.start_date <= (now() AT TIME ZONE 'UTC')::date AND c.end_date >= (now() AT TIME ZONE 'UTC')::date AND p_expires <= ((c.end_date+1)::timestamp AT TIME ZONE 'UTC') AND EXISTS (SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.account_id AND l.organization_id=a.organization_id AND l.contract_id=e.contract_id AND l.status='active' AND l.access_start <= (now() AT TIME ZONE 'UTC')::date AND l.access_end >= (now() AT TIME ZONE 'UTC')::date AND p_expires <= ((l.access_end+1)::timestamp AT TIME ZONE 'UTC'))))
 THEN RAISE EXCEPTION 'Product not entitled'; END IF;
 IF p_rotate IS NOT NULL THEN
 UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE id=p_rotate AND account_id=p_account AND revoked_at IS NULL RETURNING id INTO v_old;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credential unavailable'; END IF;
 END IF;
 INSERT INTO public.enterprise_api_keys(account_id,key_digest,expires_at) VALUES(p_account,p_digest,p_expires) RETURNING id INTO v_key;
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code)
 SELECT v_key,p_account,code FROM (SELECT DISTINCT unnest(p_products) AS code) s;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,v_actor,CASE WHEN p_rotate IS NULL THEN 'key_issued' ELSE 'key_rotated' END);
 RETURN v_key;
END $function$;
CREATE FUNCTION public.enterprise_api_organization_snapshot(p_organization uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS (
   SELECT 1 FROM public.organizations o WHERE o.id=p_organization AND
   (o.owner_id=auth.uid() OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=o.id AND m.user_id=auth.uid() AND m.role IN ('owner','admin')))
 ) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('products',COALESCE((
   SELECT jsonb_agg(jsonb_build_object('code',e.product_code,'name',p.display_name,'available',p.enabled AND p.runtime_ready AND EXISTS (SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.account_id AND l.organization_id=a.organization_id AND l.contract_id=e.contract_id AND l.status='active' AND l.access_start <= (now() AT TIME ZONE 'UTC')::date AND l.access_end >= (now() AT TIME ZONE 'UTC')::date),'monthly_limit',e.monthly_limit,'requests_per_minute',e.requests_per_minute,'consumed',COALESCE(u.consumed,0),'valid_until',e.valid_until) ORDER BY e.product_code)
   FROM public.enterprise_accounts a JOIN public.enterprise_api_entitlements e ON e.account_id=a.id JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=a.id JOIN public.enterprise_api_products p ON p.code=e.product_code
   LEFT JOIN public.enterprise_api_usage u ON u.account_id=e.account_id AND u.product_code=e.product_code AND u.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date
   WHERE a.organization_id=p_organization AND a.status='active' AND c.status='active' AND CURRENT_DATE BETWEEN c.start_date AND c.end_date AND e.enabled AND now() >= e.valid_from AND now()<e.valid_until AND e.product_code IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis')
 ),'[]'::jsonb),'active_keys',(
 SELECT count(DISTINCT k.id) FROM public.enterprise_accounts a JOIN public.enterprise_api_keys k ON k.account_id=a.id JOIN public.enterprise_api_key_scopes s ON s.key_id=k.id AND s.account_id=a.id
 WHERE a.organization_id=p_organization AND s.product_code IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis') AND EXISTS (SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,s.product_code))
 ));
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_organization_snapshot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_organization_snapshot(uuid) TO authenticated;
