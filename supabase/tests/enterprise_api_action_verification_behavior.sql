BEGIN;
ALTER TABLE public.organization_members ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';
\ir ../../docs/enterprise-agent-human-review.review.sql
\ir ../../docs/enterprise-agent-action-verification.review.sql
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
 PERFORM public.enterprise_api_issue_key(a,repeat('f',64),now()+interval '12 hours',ARRAY['evidence_verification'],NULL);
 IF jsonb_array_length(public.enterprise_api_admin_action_verifiers(a))<>2 OR jsonb_array_length(public.enterprise_api_admin_action_verifiers(foreign_account))<>1 THEN RAISE EXCEPTION 'Verifier admin list incorrect'; END IF;
 BEGIN
  PERFORM public.enterprise_api_issue_action_verifier(a,repeat('0',64),now()+interval '12 hours','Duplicate key','DOC-5',repeat('1',64)); RAISE EXCEPTION 'Duplicate signing identity accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE d uuid; aid uuid; aid2 uuid; ident jsonb; ident2 jsonb; foreign_id jsonb; req uuid:='99000000-0000-4000-8000-000000000001'; req2 uuid:='99000000-0000-4000-8000-000000000002';
 r jsonb; s jsonb; inp jsonb; action jsonb:='{"action_code":"erp.purchase_order.create","amount_minor":10000,"currency":"EUR","external_reference":"PO-1","action_digest":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}';
 u uuid:='93000000-0000-4000-8000-000000000002'; rid uuid; b text; v uuid; v2 uuid;
BEGIN
 IF public.enterprise_api_action_verifier_identity(repeat('a',64)) IS NOT NULL OR public.enterprise_api_action_verifier_identity(repeat('e',64)) IS NOT NULL OR public.enterprise_api_action_verifier_identity(repeat('f',64)) IS NOT NULL THEN RAISE EXCEPTION 'Nonverifier credential identity accepted';END IF;
 ident:=public.enterprise_api_action_verifier_identity(repeat('b',64));ident2:=public.enterprise_api_action_verifier_identity(repeat('c',64));foreign_id:=public.enterprise_api_action_verifier_identity(repeat('d',64));
 v:=(ident->>'verifier_id')::uuid;v2:=(ident2->>'verifier_id')::uuid;
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test signed source","description":"No application owner","category":"financial"}');
 d:=(r->>'decision_id')::uuid;
 IF d IS NULL THEN RAISE EXCEPTION 'Decision creation failed: %',r; END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),req,d,action);
 aid:=(r->>'authorization_id')::uuid;b:=r->'policy_binding'->>'binding_digest';
 IF aid IS NULL THEN RAISE EXCEPTION 'Binding failed: %',r;END IF;
 s:=public.enterprise_api_action_observation_summary(aid);
 IF s->>'status' IS DISTINCT FROM 'pending_source_observation' THEN RAISE EXCEPTION 'Expected pending source: %',s;END IF;
 inp:=jsonb_build_object('authorization_id',aid,'binding_digest',b,'observed_at',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'source_reference','ERP source receipt','observed_action',action);
 IF public.enterprise_api_record_action_observation(repeat('d',64),gen_random_uuid(),(foreign_id->>'verifier_id')::uuid,foreign_id->>'public_key_hex',inp,repeat('d',128)) IS NOT NULL
 OR public.enterprise_api_record_action_observation(repeat('a',64),gen_random_uuid(),v,ident->>'public_key_hex',inp,repeat('d',128)) IS NOT NULL
 OR public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),v,repeat('9',64),inp,repeat('d',128)) IS NOT NULL THEN RAISE EXCEPTION 'Cross-tenant or incorrect verifier identity accepted';END IF;
 IF public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),v,ident->>'public_key_hex',inp||jsonb_build_object('binding_digest',repeat('9',64)),repeat('d',128))->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Wrong captured digest accepted';END IF;
 IF public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),v,ident->>'public_key_hex',inp||jsonb_build_object('observed_at','2000-01-01T00:00:00.000Z'),repeat('d',128))->>'status' IS DISTINCT FROM 'observation_expired' THEN RAISE EXCEPTION 'Old observation accepted';END IF;
 IF public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),v,ident->>'public_key_hex',inp,repeat('d',127))->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Malformed signature accepted';END IF;
 rid:=gen_random_uuid();
 r:=public.enterprise_api_record_action_observation(repeat('b',64),rid,v,ident->>'public_key_hex',inp,repeat('d',128));
 IF r->>'status' IS DISTINCT FROM 'recorded' OR r->>'verdict' IS DISTINCT FROM 'matched' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Match recording failed: %',r; END IF;
 IF public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),v,ident->>'public_key_hex',inp,repeat('d',128))->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate observation accepted';END IF;
 s:=public.enterprise_api_read_bound_action_with_observation(repeat('a',64),req,true);
 IF s->'action_verification'->>'status' IS DISTINCT FROM 'source_match_recorded' OR s->'action_verification'->>'current_match_count' IS DISTINCT FROM '1'
 OR s->>'execution_allowed' IS DISTINCT FROM 'false' OR s->'action_verification'?'public_key_hex' OR s->'action_verification'?'signature_hex' OR s->'action_verification'?'source_reference'
 OR s->>'matches_current_inputs' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Agent summary incorrect: %',s;END IF;
 IF public.enterprise_api_read_bound_action_with_observation(repeat('b',64),req,true) IS NOT NULL THEN RAISE EXCEPTION 'Verifier recovered agent request';END IF;
 -- Existing matching source cannot override a signed mismatch from a second source.
 r:=public.enterprise_api_record_action_observation(repeat('c',64),gen_random_uuid(),v2,ident2->>'public_key_hex',inp||jsonb_build_object('observed_action',action||'{"amount_minor":10001}'::jsonb),repeat('d',128));
 IF r->>'verdict' IS DISTINCT FROM 'mismatch' THEN RAISE EXCEPTION 'Mismatch not recorded: %',r;END IF;
 s:=public.enterprise_api_action_observation_summary(aid);
 IF s->>'status' IS DISTINCT FROM 'source_mismatch' OR s->>'mismatch_count' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Mismatch did not override match: %',s;END IF;
 IF public.enterprise_api_record_bound_human_review_with_observation(u,aid,b,'approve','Attempted override')->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Positive recommendation overrides mismatch';END IF;
 r:=public.enterprise_api_list_bound_human_reviews_with_observation(u,NULL);
 IF r->'reviews'->0->>'can_approve' IS DISTINCT FROM 'false' OR r->'reviews'->0->'action_verification'->>'status' IS DISTINCT FROM 'source_mismatch' THEN RAISE EXCEPTION 'Human inbox mismatch: %',r; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id=rid)<>1 OR (SELECT count(*) FROM public.enterprise_api_action_observations WHERE authorization_id=aid)<>2 OR (SELECT count(*) FROM public.decision_events WHERE workspace_id=d AND payload->>'action'='api_signed_action_observation')<>2 THEN RAISE EXCEPTION 'Usage or receipt audit incorrect';END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),req2,d,action);
 aid2:=(r->>'authorization_id')::uuid;
 inp:=inp||jsonb_build_object('authorization_id',aid2,'binding_digest',r->'policy_binding'->>'binding_digest');
 r:=public.enterprise_api_record_action_observation(repeat('b',64),gen_random_uuid(),v,ident->>'public_key_hex',inp,repeat('d',128));
 IF r->>'verdict' IS DISTINCT FROM 'matched' THEN RAISE EXCEPTION 'Second match failed: %',r; END IF;
END $$;
RESET ROLE;
-- Revocation and exact restoration can never restore positive source status.
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('b',64);
UPDATE public.enterprise_api_keys SET revoked_at=NULL WHERE key_digest=repeat('b',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE a uuid; b uuid; s jsonb;
BEGIN
 SELECT id INTO a FROM public.enterprise_api_action_requests WHERE request_id='99000000-0000-4000-8000-000000000001';
 SELECT id INTO b FROM public.enterprise_api_action_requests WHERE request_id='99000000-0000-4000-8000-000000000002';
 s:=public.enterprise_api_action_observation_summary(a);
 IF s->>'status' IS DISTINCT FROM 'source_mismatch' OR s->>'current_match_count' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'Historical mismatch erased: %',s;END IF;
 s:=public.enterprise_api_action_observation_summary(b);
 IF s->>'status' IS DISTINCT FROM 'stale' OR s->>'current_match_count' IS DISTINCT FROM '0' OR s->>'recorded_observation_count' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Credential restoration revived source: %',s;END IF;
END $$;
RESET ROLE;
ROLLBACK;
