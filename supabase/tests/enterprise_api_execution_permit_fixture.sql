ALTER TABLE public.organization_members ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';
\ir ../../docs/enterprise-agent-human-review.review.sql
\ir ../../docs/enterprise-agent-action-verification.review.sql
\ir ../../docs/enterprise-agent-execution-permits.review.sql
DO $$
DECLARE a uuid:='91000000-0000-4000-8000-000000000001'; org uuid:='92000000-0000-4000-8000-000000000001'; c uuid:=gen_random_uuid(); product text;
BEGIN
 INSERT INTO public.admins(id) VALUES('93000000-0000-4000-8000-000000000001');
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic approval account','active',org),('91000000-0000-4000-8000-000000000002','Foreign','active','92000000-0000-4000-8000-000000000002');
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,org,c,'active',current_date-1,current_date+30);
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','decision_assurance','delegation_of_authority','evidence_verification');
 FOREACH product IN ARRAY ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification'] LOOP
  INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,100,now()-interval '1 hour',now()+interval '1 day',100);
 END LOOP;
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES
 (org,'93000000-0000-4000-8000-000000000001','admin'),
 (org,'93000000-0000-4000-8000-000000000002','member'),
 (org,'93000000-0000-4000-8000-000000000003','member'),
 (org,'93000000-0000-4000-8000-000000000004','member'),
 (org,'93000000-0000-4000-8000-000000000005','admin'),
 ('92000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000006','owner');
 INSERT INTO public.decision_governance_policies(id,organization_id,name,is_active,applicable_categories,min_independent_approvers,require_accountable_owner,require_supporting_evidence,require_outcome_commitments,require_risk_assessment,version_number,designated_authorities)
 VALUES('94000000-0000-4000-8000-000000000001',org,'Synthetic dual review policy',true,ARRAY['financial'],2,false,false,false,false,1,ARRAY['93000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000003']::uuid[]);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_bound_human_reviews','SELECT') OR has_table_privilege('authenticated','public.enterprise_api_bound_human_reviews','INSERT')
 OR has_function_privilege('authenticated','public.enterprise_api_record_bound_human_review(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_list_bound_human_reviews(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Human review RPC or table exposed'; END IF;
 PERFORM set_config('request.jwt.claim.sub','93000000-0000-4000-8000-000000000001',true);
 r:=public.enterprise_api_issue_agent_key('91000000-0000-4000-8000-000000000001',repeat('a',64),now()+interval '12 hours',ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification'],NULL,'{"agent_name":"Procurement agent","action_code":"erp.purchase_order.create","category":"financial","max_amount_minor":10000,"currency":"EUR","authority_reference":"DOC-1"}');
 IF r->>'agent_id' IS NULL THEN RAISE EXCEPTION 'Agent issuance failed';END IF;
END $$;
RESET ROLE;
-- SQL fixture simulates the already-verified signature assertion from the
-- trusted service Edge. Actual signing and tamper tests run in Deno CI.
DO $$
DECLARE c uuid:=gen_random_uuid(); a uuid:='91000000-0000-4000-8000-000000000002'; org uuid:='92000000-0000-4000-8000-000000000002';
BEGIN
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,org,c,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,'evidence_verification',true,100,now()-interval '1 hour',now()+interval '1 day',100);
 IF has_table_privilege('authenticated','public.enterprise_api_action_observations','SELECT') OR has_table_privilege('service_role','public.enterprise_api_action_observations','UPDATE')
 OR has_table_privilege('service_role','public.enterprise_api_action_verifiers','INSERT')
 OR has_function_privilege('authenticated','public.enterprise_api_record_action_observation(text,uuid,uuid,text,jsonb,text)','EXECUTE')
 OR has_function_privilege('anon','public.enterprise_api_action_verifier_identity(text)','EXECUTE') THEN RAISE EXCEPTION 'Action observation privilege leak'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE a uuid:='91000000-0000-4000-8000-000000000001'; foreign_account uuid:='91000000-0000-4000-8000-000000000002'; r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','93000000-0000-4000-8000-000000000002',true);
 BEGIN
  PERFORM public.enterprise_api_issue_action_verifier(a,repeat('e',64),now()+interval '12 hours','Unauthorized','DOC-1',repeat('1',64)); RAISE EXCEPTION 'Non-admin issuance succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','93000000-0000-4000-8000-000000000001',true);
 r:=public.enterprise_api_issue_action_verifier(a,repeat('b',64),now()+interval '12 hours','ERP source','DOC-1',repeat('1',64));
 IF r->>'verifier_id' IS NULL OR r->>'mode' IS DISTINCT FROM 'signed_action_observation' THEN RAISE EXCEPTION 'Verifier issuance failed';END IF;
 PERFORM public.enterprise_api_issue_action_verifier(a,repeat('c',64),now()+interval '12 hours','Second ERP source','DOC-2',repeat('2',64));
 PERFORM public.enterprise_api_issue_action_verifier(foreign_account,repeat('d',64),now()+interval '12 hours','Foreign source','DOC-3',repeat('3',64));
 PERFORM public.enterprise_api_issue_evidence_reviewer(a,repeat('e',64),now()+interval '12 hours','Claim reviewer','DOC-4');
 PERFORM public.enterprise_api_issue_key(a,repeat('f',64),now()+interval '12 hours',ARRAY['delegation_of_authority'],NULL);
 IF jsonb_array_length(public.enterprise_api_admin_action_verifiers(a))<>2 OR jsonb_array_length(public.enterprise_api_admin_action_verifiers(foreign_account))<>1 THEN RAISE EXCEPTION 'Verifier admin list incorrect'; END IF;
 BEGIN
  PERFORM public.enterprise_api_issue_action_verifier(a,repeat('0',64),now()+interval '12 hours','Duplicate key','DOC-5',repeat('1',64)); RAISE EXCEPTION 'Duplicate signing identity accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;

-- Owner-only profile enrollment, solely in the isolated test DB. Production
-- has no enrollment path and no profiles. References are synthetic fixtures.
INSERT INTO public.enterprise_api_runtime_profiles(account_id,agent_id,executor_key_id,verifier_id,policy_digest,action_code,currency,max_amount_minor,source_validation_reference,policy_validation_reference,executor_validation_reference,enabled,valid_until)
SELECT g.account_id,g.id,k.id,v.id,
 encode(sha256(convert_to((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.decision_governance_policies p WHERE p.organization_id=a.organization_id AND p.is_active)::text,'UTF8')),'hex'),
 'erp.purchase_order.create','EUR',10000,'Synthetic source trust','Synthetic exact policy validation','Synthetic executor integration',true,now()+interval '10 minutes'
FROM public.enterprise_api_agent_grants g JOIN public.enterprise_accounts a ON a.id=g.account_id
JOIN public.enterprise_api_keys k ON k.account_id=a.id AND k.key_digest=repeat('f',64)
JOIN public.enterprise_api_action_verifiers v ON v.account_id=a.id
JOIN public.enterprise_api_keys vk ON vk.id=v.key_id AND vk.key_digest=repeat('b',64);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.enterprise_api_runtime_profiles)<>1 THEN RAISE EXCEPTION 'Profile fixture incorrect'; END IF;
 IF has_table_privilege('service_role','public.enterprise_api_runtime_profiles','INSERT') OR has_table_privilege('service_role','public.enterprise_api_runtime_profiles','UPDATE')
 OR has_table_privilege('authenticated','public.enterprise_api_execution_permits','SELECT') OR has_table_privilege('service_role','public.enterprise_api_execution_permits','UPDATE')
 OR has_table_privilege('service_role','public.enterprise_api_execution_permit_terminals','DELETE')
 OR has_function_privilege('authenticated','public.enterprise_api_issue_execution_permit(text,uuid,uuid,text,text)','EXECUTE')
 OR has_function_privilege('anon','public.enterprise_api_consume_execution_permit(text,uuid,uuid,text,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Permit private state exposed'; END IF;
END $$;
CREATE FUNCTION public.test_runtime_prepare(p_request uuid,p_complete boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE r jsonb; d uuid; aid uuid; b text; v jsonb; obs jsonb; action jsonb:='{"action_code":"erp.purchase_order.create","amount_minor":10000,"currency":"EUR","external_reference":"PO-1","action_digest":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}';
BEGIN
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test runtime permit","description":"No application owner","category":"financial"}');
 d:=(r->>'decision_id')::uuid;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),p_request,d,action);
 aid:=(r->>'authorization_id')::uuid;b:=r->'policy_binding'->>'binding_digest';
 IF aid IS NULL THEN RAISE EXCEPTION 'Binding failed: %',r; END IF;
 IF p_complete THEN
  v:=public.enterprise_api_action_verifier_identity(repeat('b',64));
  obs:=jsonb_build_object('authorization_id',aid,'binding_digest',b,'observed_at',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'source_reference','Synthetic ERP receipt','observed_action',action);
  r:=public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),(v->>'verifier_id')::uuid,v->>'public_key_hex',obs,repeat('d',128));
  IF r->>'verdict' IS DISTINCT FROM 'matched' THEN RAISE EXCEPTION 'Observation failed: %',r; END IF;
  r:=public.enterprise_api_record_bound_human_review_with_observation('93000000-0000-4000-8000-000000000002',aid,b,'approve','Reviewed specific action');
  IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'First recommendation failed: %',r; END IF;
  r:=public.enterprise_api_record_bound_human_review_with_observation('93000000-0000-4000-8000-000000000003',aid,b,'approve','Reviewed independently');
  IF r->'human_review'->>'status' IS DISTINCT FROM 'required_reviews_recorded' THEN RAISE EXCEPTION 'Human review incomplete: %',r; END IF;
 END IF;
 RETURN jsonb_build_object('authorization_id',aid,'binding_digest',b,'action',action);
END $$;
CREATE FUNCTION public.test_runtime_issue(p_request uuid,p_secret text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE r jsonb; p jsonb;
BEGIN
 r:=public.test_runtime_prepare(p_request,true);
 p:=public.enterprise_api_issue_execution_permit(repeat('a',64),gen_random_uuid(),(r->>'authorization_id')::uuid,r->>'binding_digest',p_secret);
 IF p->>'status' IS DISTINCT FROM 'issued' OR p->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Permit not issued: %',p; END IF;
 RETURN r||p;
END $$;
