BEGIN;
\i docs/enterprise-automatic-unified-response.review.sql
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; d text; product text;
BEGIN
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','outcome_intelligence','decision_trail','evidence_verification','war_room','decision_replay','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','pattern_intelligence','governance_report');
 FOREACH d IN ARRAY ARRAY[repeat('a',64),repeat('b',64)] LOOP
  a:=gen_random_uuid();o:=gen_random_uuid();c:=gen_random_uuid();k:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic reporting test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
  FOREACH product IN ARRAY ARRAY['decision_ledger','outcome_intelligence','decision_trail','evidence_verification','war_room','decision_replay','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','pattern_intelligence','governance_report'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,CASE WHEN product='evidence_verification' THEN 2 ELSE 100 END,now()-interval '1 hour',now()+interval '1 day',100);
   INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,product);
  END LOOP;
  IF d=repeat('a',64) THEN
   k:=gen_random_uuid();
   INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,repeat('c',64),now()+interval '1 day');
   INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,'outcome_intelligence');
  END IF;
 END LOOP;
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE reg uuid:=gen_random_uuid();d uuid; r jsonb; before_usage jsonb; sections text[]:=ARRAY['analysis','decision_trail','decision_replay','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','evidence_verification','outcome_intelligence','reported_outcomes','pattern_intelligence','governance_report'];
BEGIN
 IF has_function_privilege('authenticated','public.enterprise_api_read_automatic_decision(text,uuid,uuid,text[],integer,integer,boolean,boolean,boolean)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_read_automatic_decision(text,uuid,uuid,text[],integer,integer,boolean,boolean,boolean)','EXECUTE') THEN RAISE EXCEPTION 'Automatic RPC exposure'; END IF;
 r:=public.enterprise_api_register_decision(repeat('a',64),reg,'{"title":"Test automatic response","description":"No application user"}');
 d:=(r->>'decision_id')::uuid;
 IF public.enterprise_api_read_automatic_decision(repeat('b',64),reg,NULL,sections,0,5,true) IS NOT NULL OR public.enterprise_api_read_automatic_decision(repeat('b',64),NULL,d,sections,0,5,true) IS NOT NULL OR public.enterprise_api_read_automatic_decision(repeat('c',64),reg,NULL,sections,0,5,true) IS NOT NULL THEN RAISE EXCEPTION 'Tenant or ledger isolation failed';END IF;
 IF public.enterprise_api_read_automatic_decision(repeat('a',64),reg,d,sections,0,5,true)->>'status' IS DISTINCT FROM 'invalid_input' OR public.enterprise_api_read_automatic_decision(repeat('a',64),reg,NULL,ARRAY['analysis','analysis'],0,5,true)->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Invalid selector accepted';END IF;
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),reg,NULL,sections,0,5,true);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'response_mode' IS DISTINCT FROM 'automatic' OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR r->>'request_id' IS DISTINCT FROM reg::text OR r->>'decision_id' IS DISTINCT FROM d::text OR jsonb_array_length(r->'coverage'->'included')<>14 OR (SELECT count(*) FROM jsonb_object_keys(r->'sections'))<>14 OR r->'sections'->'analysis'->>'status' IS DISTINCT FROM 'not_available' THEN RAISE EXCEPTION 'Automatic full record failed: %',r; END IF;
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),NULL,d,ARRAY['decision_trail','reported_outcomes','evidence_verification'],1,5,true);
 IF r->>'status' IS DISTINCT FROM 'ok' OR (SELECT count(*) FROM jsonb_object_keys(r->'sections'))<>3 OR r->'coverage'->'not_included' ? 'decision_trail' OR NOT (r->'coverage'->'not_included' ? 'decision_map') THEN RAISE EXCEPTION 'Runtime projection intersection failed: %',r; END IF;
 before_usage:=public.enterprise_api_read_access(repeat('a',64));
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),reg,NULL,sections,0,5,true);
 IF r->>'status' IS DISTINCT FROM 'quota_exceeded' OR r?'sections' OR before_usage->'capabilities' IS DISTINCT FROM public.enterprise_api_read_access(repeat('a',64))->'capabilities' THEN RAISE EXCEPTION 'Quota rollback failed: %',r; END IF;
END $$;
RESET ROLE;
-- Remove scope and verify automatic coverage excludes it without disclosing records.
DELETE FROM public.enterprise_api_key_scopes WHERE key_id=(SELECT id FROM public.enterprise_api_keys WHERE key_digest=repeat('a',64)) AND product_code IN ('evidence_verification','decision_map');
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; d uuid; reg uuid:=gen_random_uuid(); before_usage jsonb;
BEGIN
 r:=public.enterprise_api_start_governed_analysis(repeat('a',64),reg,'{"title":"Governed automatic workflow","description":"Synthetic test"}','[]');
 d:=(r->>'decision_id')::uuid;
 IF r->>'status' IS DISTINCT FROM 'running' THEN RAISE EXCEPTION 'Workflow setup failed: %',r;END IF;
 before_usage:=public.enterprise_api_read_access(repeat('a',64));
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),reg,NULL,ARRAY['analysis','decision_map','decision_trail'],0,5,true);
 IF r->>'status' IS DISTINCT FROM 'running' OR r->>'response_mode' IS DISTINCT FROM 'automatic' OR r?'sections' OR before_usage->'capabilities' IS DISTINCT FROM public.enterprise_api_read_access(repeat('a',64))->'capabilities' THEN RAISE EXCEPTION 'Poll started metered reads: %',r;END IF;
 IF public.enterprise_api_read_automatic_decision(repeat('a',64),reg,NULL,ARRAY['analysis'],0,5,false)->>'status' IS DISTINCT FROM 'unavailable' THEN RAISE EXCEPTION 'Disabled required governance bypass'; END IF;
END $$;
RESET ROLE;
-- Explicitly simulate terminal failure without new worker/provider calls.
UPDATE public.enterprise_api_war_room_sessions SET status='failed',completed_at=now() WHERE account_id=(SELECT account_id FROM public.enterprise_api_keys WHERE key_digest=repeat('a',64));
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; reg uuid;
BEGIN
 SELECT api_registration_request_id INTO reg FROM public.workspaces WHERE name='Governed automatic workflow';
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),reg,NULL,ARRAY['analysis','decision_map','decision_trail','evidence_verification'],0,5,true);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'analysis_status' IS DISTINCT FROM 'failed' OR r->'sections'?'decision_map' OR r->'sections'?'evidence_verification' OR NOT (r->'sections'?'decision_trail') OR r->'sections'->'analysis'->>'status' IS DISTINCT FROM 'failed' THEN RAISE EXCEPTION 'Terminal failure or eligible scope projection incorrect: %',r;END IF;
END $$;
RESET ROLE;
ROLLBACK;
