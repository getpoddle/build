CREATE FUNCTION public.enterprise_api_admin_allocate_public_suites(p_account uuid, p_contract uuid, p_suites text[], p_limit bigint, p_rate integer, p_from timestamp with time zone, p_until timestamp with time zone, p_exclude text[] DEFAULT ARRAY[]::text[], p_include text[] DEFAULT ARRAY[]::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_code text; v_selected text[]; BEGIN
IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
IF p_suites IS NULL OR p_include IS NULL OR p_exclude IS NULL OR p_limit IS NULL OR p_limit<1 OR p_rate IS NULL OR p_rate NOT BETWEEN 1 AND 10000 OR p_from IS NULL OR p_until IS NULL OR p_from>=p_until THEN RAISE EXCEPTION 'Invalid configuration'; END IF;
IF EXISTS(SELECT 1 FROM unnest(p_suites) x WHERE x IS NULL OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_suite_products s WHERE s.suite_code=x)) OR EXISTS(SELECT 1 FROM unnest(p_include||p_exclude) x WHERE x IS NULL OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_suite_products s WHERE s.product_code=x)) THEN RAISE EXCEPTION 'Unknown suite or capability'; END IF;
PERFORM 1 FROM public.enterprise_accounts WHERE id=p_account AND status='active' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Active account required'; END IF;
IF NOT EXISTS(SELECT 1 FROM public.enterprise_contracts c WHERE c.id=p_contract AND c.account_id=p_account AND c.status='active' AND p_from >= (c.start_date::timestamp AT TIME ZONE 'UTC') AND p_until <= ((c.end_date+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'Active matching contract and valid dates required'; END IF;
SELECT coalesce(array_agg(s.product_code ORDER BY s.product_code),ARRAY[]::text[]) INTO v_selected FROM public.enterprise_api_suite_products s WHERE (s.suite_code=ANY(p_suites) OR s.product_code=ANY(p_include)) AND NOT s.product_code=ANY(p_exclude) AND s.product_code IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis');
IF EXISTS(SELECT 1 FROM unnest(p_include) x WHERE x NOT IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis')) THEN RAISE EXCEPTION 'Not a public API capability'; END IF;
IF EXISTS(SELECT 1 FROM public.enterprise_api_products p WHERE p.code=ANY(v_selected) AND NOT(p.enabled AND p.runtime_ready)) THEN RAISE EXCEPTION 'Selected capability unavailable'; END IF;
IF EXISTS(SELECT 1 FROM public.enterprise_api_entitlements e WHERE e.account_id=p_account AND e.contract_id<>p_contract AND e.enabled AND e.product_code=ANY(v_selected)) THEN RAISE EXCEPTION 'Capability assigned to another contract'; END IF;
FOR v_code IN SELECT unnest(v_selected) LOOP
PERFORM public.enterprise_api_admin_set_entitlement(p_account,p_contract,v_code,true,p_limit,p_from,p_until);
UPDATE public.enterprise_api_entitlements SET requests_per_minute=p_rate WHERE account_id=p_account AND product_code=v_code;
END LOOP;
UPDATE public.enterprise_api_entitlements e SET enabled=false WHERE e.account_id=p_account AND e.contract_id=p_contract AND e.enabled AND NOT e.product_code=ANY(v_selected) AND e.product_code IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis') AND EXISTS(SELECT 1 FROM public.enterprise_api_suite_products s WHERE s.product_code=e.product_code);
INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),'suite_allocation:'||array_to_string(v_selected,','));
RETURN jsonb_build_object('status','ok','products',v_selected,'count',cardinality(v_selected)); END $function$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_allocate_public_suites(uuid,uuid,text[],bigint,integer,timestamptz,timestamptz,text[],text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_allocate_public_suites(uuid,uuid,text[],bigint,integer,timestamptz,timestamptz,text[],text[]) TO authenticated;
