BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); d text:=repeat('d',64); p text; r jsonb; req uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Package C test','active',o);
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
 INSERT INTO public.workspaces(id,organization_id,is_encrypted,decision_category,decision_status) VALUES(w,o,false,'strategy','approved'),(f,gen_random_uuid(),false,'foreign','approved'),(e,o,true,'encrypted','approved');
 INSERT INTO public.workspace_decision_links(id,workspace_id,linked_workspace_id,relationship_type) VALUES(gen_random_uuid(),w,f,'related'),(gen_random_uuid(),w,e,'related');
 INSERT INTO public.workspace_synthesis(workspace_id,cognitive_bias_flags,risk_signals,decision_health_score) VALUES(w,'[{"bias_name":"confirmation_bias"}]','[{"severity":"high"},{"severity":"high"}]',80),(f,'[{"bias_name":"foreign_secret"}]','[{"severity":"critical"}]',10),(e,'[{"bias_name":"encrypted_secret"}]','[{"severity":"critical"}]',10);
 FOREACH p IN ARRAY ARRAY['decision_ledger','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','evidence_verification','outcome_intelligence','governance_report','pattern_intelligence','quick_analysis'] LOOP
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code=p;
 IF p<>'quick_analysis' AND public.enterprise_api_read_governance(d,w,p,0,1) IS NOT NULL THEN RAISE EXCEPTION 'Missing scope accepted: %',p; END IF;
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,p,true,3,now()-interval '1 hour',now()+interval '1 day',100);
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,p);
 IF p='quick_analysis' THEN
 IF public.enterprise_api_reserve_quick_analysis(d,req)->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Quick reservation failed'; END IF;
 IF public.enterprise_api_reserve_quick_analysis(d,req)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate accepted'; END IF;
 ELSE
 r:=public.enterprise_api_read_governance(d,w,p,0,100);
 IF r->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'Read failed: %',p; END IF;
 IF p='decision_map' AND jsonb_array_length(r->'data'->'links') IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Map leak'; END IF;
 IF p='pattern_intelligence' AND (r->'data'->'categories'->0->>'category' IS DISTINCT FROM 'strategy' OR jsonb_array_length(r->'data'->'categories') IS DISTINCT FROM 1) THEN RAISE EXCEPTION 'Pattern leak'; END IF;
 IF p='pattern_intelligence' AND (r->'data'->'behavioral_analytics'->>'sample_size' IS DISTINCT FROM '1' OR r->'data'->'behavioral_analytics'->>'dominant_bias' IS DISTINCT FROM 'confirmation_bias' OR r->'data'->'behavioral_analytics'->>'decision_style' IS DISTINCT FROM 'insufficient_data' OR r->'data'->'behavioral_analytics'->'risk_tolerance'->>'medium' IS DISTINCT FROM '1') THEN RAISE EXCEPTION 'Behavioral analytics mismatch'; END IF;
 IF public.enterprise_api_read_governance(d,f,p,0,1) IS NOT NULL OR public.enterprise_api_read_governance(d,e,p,0,1) IS NOT NULL THEN RAISE EXCEPTION 'Tenant or encryption bypass: %',p; END IF;
 IF public.enterprise_api_read_governance(d,w,p,0,1)->>'status' IS DISTINCT FROM 'quota_exceeded' THEN RAISE EXCEPTION 'Quota bypass: %',p; END IF;
 END IF;
 END LOOP;
 UPDATE public.enterprise_licences SET status='suspended' WHERE account_id=a;
 IF public.enterprise_api_reserve_quick_analysis(d,gen_random_uuid())->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'Suspension bypass'; END IF;
 IF public.enterprise_api_read_governance(d,w,'decision_ledger',0,1) IS NOT NULL THEN RAISE EXCEPTION 'Read suspension bypass'; END IF;
 IF has_function_privilege('anon','public.enterprise_api_read_governance(text,uuid,text,integer,integer)','EXECUTE') OR has_function_privilege('authenticated','public.enterprise_api_read_governance(text,uuid,text,integer,integer)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_reserve_quick_analysis(text,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.enterprise_api_reserve_quick_analysis(text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'RPC exposure'; END IF;
END $$;
ROLLBACK;
