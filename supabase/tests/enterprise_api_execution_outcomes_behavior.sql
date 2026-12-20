BEGIN;
\ir enterprise_api_execution_permit_fixture.sql
\ir ../../docs/enterprise-agent-execution-outcomes.review.sql
\ir ../../docs/enterprise-execution-outcome-reviews.review.sql
\ir ../../docs/enterprise-automatic-unified-response.review.sql
UPDATE public.enterprise_api_products SET enabled=true,runtime_ready=true WHERE code='outcome_intelligence';
INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute)
 SELECT account_id,id,'outcome_intelligence',true,100,now()-interval '1 hour',now()+interval '1 day',100 FROM public.enterprise_contracts WHERE account_id='91000000-0000-4000-8000-000000000001';
-- Read-only credential includes Ledger for unified recovery and Outcome
-- Intelligence for receipts. It is not the executor or source credential.
INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES('91000000-0000-4000-8000-000000000003','91000000-0000-4000-8000-000000000001',repeat('7',64),now()+interval '1 day');
INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES
 ('91000000-0000-4000-8000-000000000003','91000000-0000-4000-8000-000000000001','decision_ledger'),
 ('91000000-0000-4000-8000-000000000003','91000000-0000-4000-8000-000000000001','outcome_intelligence');
SET LOCAL ROLE service_role;
DO $$
DECLARE p jsonb; i jsonb; r jsonb; v jsonb; other jsonb; pid uuid; did uuid; req uuid:=gen_random_uuid(); moment text; h text; h2 text; success_executor uuid; success_source uuid; failure_source uuid;
 reviewer_a uuid:='93000000-0000-4000-8000-000000000002'; reviewer_b uuid:='93000000-0000-4000-8000-000000000003';
 administrator uuid:='93000000-0000-4000-8000-000000000005'; outsider uuid:='93000000-0000-4000-8000-000000000006';
 org uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_execution_outcomes','SELECT') OR has_table_privilege('service_role','public.enterprise_api_execution_outcomes','UPDATE')
 OR has_function_privilege('authenticated','public.enterprise_api_record_execution_outcome(text,uuid,text,jsonb,uuid,text,text)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_read_execution_outcomes(text,uuid,integer,integer)','EXECUTE') THEN RAISE EXCEPTION 'Outcome receipt privilege leak';END IF;
 p:=public.test_runtime_issue(gen_random_uuid(),repeat('1',64));pid:=(p->>'permit_id')::uuid;
 SELECT decision_id INTO did FROM public.enterprise_api_action_requests WHERE id=(p->>'authorization_id')::uuid;
 v:=public.enterprise_api_action_verifier_identity(repeat('b',64));other:=public.enterprise_api_action_verifier_identity(repeat('c',64));
 i:=jsonb_build_object('permit_id',pid,'authorization_id',p->>'authorization_id','binding_digest',p->>'binding_digest','action_digest',p->'action'->>'action_digest','outcome','unknown','result_digest',repeat('1',64),'observed_at',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'source_reference','ERP receipt');
 IF public.enterprise_api_record_execution_outcome(repeat('f',64),req,'executor',i,NULL,NULL,NULL)->>'status' IS DISTINCT FROM 'not_consumed' THEN RAISE EXCEPTION 'Unconsumed permit outcome accepted';END IF;
 r:=public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),pid,repeat('1',64),p->>'binding_digest',p->'action');
 IF r->>'execution_allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Fixture consumption failed: %',r;END IF;
 i:=i||jsonb_build_object('observed_at',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 IF public.enterprise_api_record_execution_outcome(repeat('a',64),req,'executor',i,NULL,NULL,NULL) IS NOT NULL OR public.enterprise_api_record_execution_outcome(repeat('c',64),req,'signed_source',i,(other->>'verifier_id')::uuid,other->>'public_key_hex',repeat('a',128)) IS NOT NULL THEN RAISE EXCEPTION 'Wrong reporter identity accepted';END IF;
 IF public.enterprise_api_record_execution_outcome(repeat('f',64),req,'executor',i||jsonb_build_object('action_digest',repeat('9',64)),NULL,NULL,NULL)->>'status' IS DISTINCT FROM 'binding_mismatch' THEN RAISE EXCEPTION 'Wrong action accepted'; END IF;
 r:=public.enterprise_api_read_execution_outcomes(repeat('7',64),did,0,5);
 IF r->'data'->'execution_outcomes'->0->>'reconciliation_status' IS DISTINCT FROM 'not_observed' THEN RAISE EXCEPTION 'Missing initial receipt state: %',r; END IF;
 r:=public.enterprise_api_record_execution_outcome(repeat('f',64),req,'executor',i,NULL,NULL,NULL);
 IF r->>'status' IS DISTINCT FROM 'recorded' OR r->>'reconciliation_status' IS DISTINCT FROM 'unknown' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Unknown state not retained: %',r; END IF;
 IF public.enterprise_api_record_execution_outcome(repeat('f',64),req,'executor',i,NULL,NULL,NULL)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Replayed report accepted';END IF;
 i:=i||jsonb_build_object('outcome','succeeded','result_digest',repeat('2',64),'observed_at',to_char((clock_timestamp()+interval '1 second') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 r:=public.enterprise_api_record_execution_outcome(repeat('f',64),gen_random_uuid(),'executor',i,NULL,NULL,NULL);
 IF r->>'reconciliation_status' IS DISTINCT FROM 'executor_reported_unverified' THEN RAISE EXCEPTION 'Executor report incorrectly verified: %',r;END IF;
 -- SQL fixture simulates valid Edge signature; real signing/tamper checked in Deno.
 r:=public.enterprise_api_record_execution_outcome(repeat('b',64),gen_random_uuid(),'signed_source',i,(v->>'verifier_id')::uuid,v->>'public_key_hex',repeat('a',128));
 IF r->>'reconciliation_status' IS DISTINCT FROM 'matched_signed_reports' OR r->>'verification_level' IS DISTINCT FROM 'registered_assertions_only' OR r->>'reported_outcome' IS DISTINCT FROM 'succeeded' THEN RAISE EXCEPTION 'Source agreement not recorded: %',r;END IF;
 r:=public.enterprise_api_read_automatic_decision(repeat('7',64),NULL,did,ARRAY['outcome_intelligence'],0,5,true,true);
 IF r->'sections'->'outcome_intelligence'->'data'->'execution_outcomes'->0->>'reconciliation_status' IS DISTINCT FROM 'matched_signed_reports' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Unified outcome missing: %',r;END IF;
 i:=i||jsonb_build_object('outcome','failed','result_digest',repeat('3',64),'observed_at',to_char((clock_timestamp()+interval '2 seconds') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 r:=public.enterprise_api_record_execution_outcome(repeat('b',64),gen_random_uuid(),'signed_source',i,(v->>'verifier_id')::uuid,v->>'public_key_hex',repeat('b',128));
 IF r->>'reconciliation_status' IS DISTINCT FROM 'disputed' OR r->>'reported_outcome' IS NOT NULL THEN RAISE EXCEPTION 'Contradictory assertion concealed: %',r;END IF;
 r:=public.enterprise_api_read_execution_outcomes(repeat('7',64),did,0,5);
 IF r->'data'->'execution_outcomes'->0->>'reconciliation_status' IS DISTINCT FROM 'disputed' OR r::text LIKE '%signature_hex%' OR r::text LIKE '%permit_digest%' OR public.enterprise_api_read_execution_outcomes(repeat('b',64),did,0,5) IS NOT NULL THEN RAISE EXCEPTION 'Unsafe outcome projection: %',r;END IF;
 IF (SELECT count(*) FROM public.enterprise_api_execution_outcomes WHERE permit_id=pid)<>4 OR (SELECT count(*) FROM public.decision_events WHERE workspace_id=did AND payload->>'action'='api_execution_outcome_observation')<>4 THEN RAISE EXCEPTION 'Outcome audit count incorrect';END IF;
 -- Human review supplements, but never replaces, conflicting source assertions.
 IF has_table_privilege('authenticated','public.enterprise_api_execution_outcome_reviews','SELECT') OR has_table_privilege('service_role','public.enterprise_api_execution_outcome_reviews','UPDATE')
 OR has_function_privilege('authenticated','public.enterprise_api_record_outcome_review(uuid,uuid,text,uuid,text,text)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_list_outcome_reviews(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Outcome review privilege leak';END IF;
 h:=public.enterprise_api_outcome_review_inputs(pid)->>'review_digest';
 SELECT id INTO success_executor FROM public.enterprise_api_execution_outcomes WHERE permit_id=pid AND reporter_kind='executor' AND outcome='succeeded';
 SELECT id INTO success_source FROM public.enterprise_api_execution_outcomes WHERE permit_id=pid AND reporter_kind='signed_source' AND outcome='succeeded';
 SELECT id INTO failure_source FROM public.enterprise_api_execution_outcomes WHERE permit_id=pid AND reporter_kind='signed_source' AND outcome='failed';
 r:=public.enterprise_api_list_outcome_reviews(reviewer_a,NULL);
 IF r->'reviews'->0->>'can_review' IS DISTINCT FROM 'true' OR jsonb_array_length(r->'reviews'->0->'candidates')<>4 THEN RAISE EXCEPTION 'Designated inbox failed: %',r;END IF;
 r:=public.enterprise_api_list_outcome_reviews(administrator,org);
 IF r->'reviews'->0->>'can_review' IS DISTINCT FROM 'false' OR public.enterprise_api_list_outcome_reviews(outsider,org) IS NOT NULL THEN RAISE EXCEPTION 'Admin/tenant scope leak: %',r;END IF;
 IF public.enterprise_api_record_outcome_review(administrator,pid,h,success_executor,'Admin attempt','ERP') IS NOT NULL
 OR public.enterprise_api_record_outcome_review(outsider,pid,h,success_executor,'Outsider attempt','ERP') IS NOT NULL THEN RAISE EXCEPTION 'Unauthorized human determination';END IF;
 IF public.enterprise_api_record_outcome_review(reviewer_a,pid,repeat('0',64),success_executor,'Stale','ERP')->>'status' IS DISTINCT FROM 'stale'
 OR public.enterprise_api_record_outcome_review(reviewer_a,pid,h,gen_random_uuid(),'Wrong receipt','ERP')->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Digest or receipt validation failed';END IF;
 r:=public.enterprise_api_record_outcome_review(reviewer_a,pid,h,success_executor,'Reviewed evidence A','ERP-1');
 IF r->'human_resolution'->>'status' IS DISTINCT FROM 'pending_review' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'First review prematurely resolved evidence: %',r;END IF;
 IF public.enterprise_api_record_outcome_review(reviewer_a,pid,h,failure_source,'Attempt overwrite','ERP')->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Review overwrite accepted';END IF;
 r:=public.enterprise_api_record_outcome_review(reviewer_b,pid,h,success_source,'Reviewed evidence B','ERP-2');
 IF r->'human_resolution'->>'status' IS DISTINCT FROM 'human_determination_recorded' OR r->'human_resolution'->>'determined_outcome' IS DISTINCT FROM 'succeeded' OR r->'human_resolution'->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Dual determination failed: %',r;END IF;
 r:=public.enterprise_api_read_automatic_decision(repeat('7',64),NULL,did,ARRAY['outcome_intelligence'],0,5,true,true);
 IF r->'sections'->'outcome_intelligence'->'data'->'execution_outcomes'->0->>'reconciliation_status' IS DISTINCT FROM 'disputed'
 OR r->'sections'->'outcome_intelligence'->'data'->'execution_outcomes'->0->'human_resolution'->>'status' IS DISTINCT FROM 'human_determination_recorded' THEN RAISE EXCEPTION 'Unified human determination missing or underlying dispute overwritten: %',r;END IF;
 i:=i||jsonb_build_object('result_digest',repeat('4',64),'observed_at',to_char((clock_timestamp()+interval '3 seconds') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 r:=public.enterprise_api_record_execution_outcome(repeat('b',64),gen_random_uuid(),'signed_source',i,(v->>'verifier_id')::uuid,v->>'public_key_hex',repeat('c',128));
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'New receipt not recorded: %',r;END IF;
 r:=public.enterprise_api_outcome_review_summary(pid);h2:=r->>'review_digest';
 IF r->>'status' IS DISTINCT FROM 'stale' OR h2=h OR r->>'historical_review_count' IS DISTINCT FROM '2' OR r->>'determined_outcome' IS NOT NULL THEN RAISE EXCEPTION 'Old determination was not invalidated: %',r;END IF;
 IF public.enterprise_api_record_outcome_review(reviewer_a,pid,h,success_executor,'Old evidence','ERP')->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Stale review accepted';END IF;
 r:=public.enterprise_api_record_outcome_review(reviewer_a,pid,h2,success_executor,'Reviewed new evidence','ERP-3');
 r:=public.enterprise_api_record_outcome_review(reviewer_b,pid,h2,NULL,'Cannot resolve conflicts','ERP-4');
 IF r->'human_resolution'->>'status' IS DISTINCT FROM 'human_disagreement' OR r->'human_resolution'->>'determined_outcome' IS NOT NULL
 OR (SELECT count(*) FROM public.enterprise_api_execution_outcome_reviews WHERE permit_id=pid)<>4 THEN RAISE EXCEPTION 'Disagreement concealed or review history lost: %',r;END IF;
 IF (SELECT count(*) FROM public.decision_events WHERE workspace_id=did AND payload->>'action'='api_execution_outcome_human_review')<>4 THEN RAISE EXCEPTION 'Human review audit missing';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN RAISE EXCEPTION 'Outcome changed decision lifecycle';END IF;
END $$;
RESET ROLE;
ROLLBACK;
