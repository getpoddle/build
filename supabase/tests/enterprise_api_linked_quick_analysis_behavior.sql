BEGIN;
\i docs/enterprise-automatic-unified-response.review.sql
DO $$
DECLARE a uuid;o uuid;c uuid;k uuid;d text;product text;
BEGIN
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','quick_analysis','decision_trail');
 FOREACH d IN ARRAY ARRAY[repeat('a',64),repeat('b',64),repeat('c',64)] LOOP
  a:=gen_random_uuid();o:=gen_random_uuid();c:=gen_random_uuid();k:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic Quick Analysis','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
  FOREACH product IN ARRAY ARRAY['decision_ledger','quick_analysis','decision_trail'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,CASE WHEN d=repeat('c',64) AND product='quick_analysis' THEN 1 ELSE 100 END,now()-interval '1 hour',now()+interval '1 day',100);
   IF NOT(d=repeat('b',64) AND product='quick_analysis') THEN INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,product);END IF;
  END LOOP;
 END LOOP;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE req uuid:=gen_random_uuid();r jsonb;d uuid;j public.enterprise_api_quick_analysis_jobs%ROWTYPE;before_usage jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_quick_analysis_jobs','SELECT') OR has_function_privilege('anon','public.enterprise_api_claim_quick_job()','EXECUTE') OR has_function_privilege('authenticated','public.enterprise_api_finish_quick_job(uuid,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Quick queue exposed';END IF;
 IF public.enterprise_api_start_quick_decision(repeat('b',64),req,'{"title":"Missing scope","description":"No Quick Analysis"}')->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'Missing Quick scope accepted'; END IF;
 r:=public.enterprise_api_start_quick_decision(repeat('a',64),req,'{"title":"Quick decision","description":"Synthetic context"}'); d:=(r->>'decision_id')::uuid;
 IF r->>'status' IS DISTINCT FROM 'running' OR r->>'analysis_type' IS DISTINCT FROM 'quick_analysis' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Quick start failure %',r; END IF;
 IF public.enterprise_api_start_quick_decision(repeat('a',64),req,'{"title":"No duplicate","description":"No repeat"}')->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate Quick submission'; END IF;
 IF public.enterprise_api_read_quick_decision(repeat('b',64),req) IS NOT NULL OR public.enterprise_api_read_quick_decision(repeat('c',64),req) IS NOT NULL OR EXISTS(SELECT 1 FROM public.enterprise_api_war_room_sessions WHERE decision_id=d) THEN RAISE EXCEPTION 'Wrong tenant or unwanted War Room';END IF;
 before_usage:=public.enterprise_api_read_access(repeat('a',64));
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),req,NULL,ARRAY['decision_trail'],0,5,true,false,true);
 IF r->>'status' IS DISTINCT FROM 'running' OR r->>'analysis_type' IS DISTINCT FROM 'quick_analysis' OR before_usage->'capabilities' IS DISTINCT FROM public.enterprise_api_read_access(repeat('a',64))->'capabilities' THEN RAISE EXCEPTION 'Quick poll incurred read usage: %',r;END IF;
 IF public.enterprise_api_read_automatic_decision(repeat('a',64),req,NULL,ARRAY['analysis'],0,5,true,false,false)->>'status' IS DISTINCT FROM 'unavailable' THEN RAISE EXCEPTION 'Disabled Quick read bypassed';END IF;
 SELECT * INTO j FROM public.enterprise_api_claim_quick_job();
 IF j.decision_id IS DISTINCT FROM d OR NOT public.enterprise_api_quick_claim_current(j.id,j.claim_token) OR EXISTS(SELECT 1 FROM public.enterprise_api_claim_quick_job()) THEN RAISE EXCEPTION 'Claim not exclusive'; END IF;
 IF public.enterprise_api_finish_quick_job(j.id,gen_random_uuid(),'{"analysis":"tampered","advisory_only":true}') IS NOT NULL THEN RAISE EXCEPTION 'Wrong claim accepted';END IF;
 IF public.enterprise_api_finish_quick_job(j.id,j.claim_token,'{"analysis":"Advisory Quick Analysis result","advisory_only":true}') IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION 'Quick finish failed';END IF;
 IF public.enterprise_api_finish_quick_job(j.id,j.claim_token,'{"analysis":"Repeated","advisory_only":true}') IS NOT NULL THEN RAISE EXCEPTION 'Completion replay';END IF;
 r:=public.enterprise_api_read_quick_decision(repeat('a',64),req);
 IF r->>'status' IS DISTINCT FROM 'completed' OR r->>'analysis_recorded' IS DISTINCT FROM 'true' OR r->'result'->>'analysis' IS DISTINCT FROM 'Advisory Quick Analysis result' THEN RAISE EXCEPTION 'Quick result recovery: %',r;END IF;
 r:=public.enterprise_api_read_automatic_decision(repeat('a',64),req,NULL,ARRAY['decision_trail'],0,5,true,false,true);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->'sections'->'analysis'->>'analysis_type' IS DISTINCT FROM 'quick_analysis' OR r->'sections'->'analysis'->'result'->>'analysis' IS DISTINCT FROM 'Advisory Quick Analysis result' OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR NOT(r->'coverage'->'included'?'analysis') THEN RAISE EXCEPTION 'Quick unified response wrong: %',r;END IF;
 IF (SELECT count(*) FROM public.decision_events WHERE workspace_id=d AND event_type='agent_analysis')<>1 OR (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id=req AND product_code IN ('quick_analysis','decision_ledger'))<>2 THEN RAISE EXCEPTION 'Quick atomic usage/audit wrong';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=d AND status='draft') THEN RAISE EXCEPTION 'Quick changed lifecycle';END IF;
 -- Quota exhaustion rolls back the newly registered decision.
 IF public.enterprise_api_reserve_quick_analysis(repeat('c',64),gen_random_uuid())->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Quota fixture'; END IF;
 req:=gen_random_uuid();
 r:=public.enterprise_api_start_quick_decision(repeat('c',64),req,'{"title":"Quota rollback","description":"No job"}');
 IF r->>'status' IS DISTINCT FROM 'quota_exceeded' OR EXISTS(SELECT 1 FROM public.workspaces WHERE api_registration_request_id=req) OR EXISTS(SELECT 1 FROM public.enterprise_api_requests WHERE request_id=req) THEN RAISE EXCEPTION 'Partial registration on quota failure: %',r; END IF;
END $$;
-- Simulate original credential revocation during provider dispatch: no
-- result/audit publication and no requeue. A fresh authorized account key may
-- recover the failed state, but cannot repeat execution.
DO $$
DECLARE r jsonb;j public.enterprise_api_quick_analysis_jobs%ROWTYPE;
BEGIN
 r:=public.enterprise_api_start_quick_decision(repeat('a',64),'99500000-0000-4000-8000-000000000001','{"title":"Late result","description":"Original credential revoked"}');
 SELECT * INTO j FROM public.enterprise_api_claim_quick_job();
 IF j.request_id IS DISTINCT FROM '99500000-0000-4000-8000-000000000001'::uuid THEN RAISE EXCEPTION 'Late claim fixture';END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('a',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE j public.enterprise_api_quick_analysis_jobs%ROWTYPE;
BEGIN
 SELECT * INTO j FROM public.enterprise_api_quick_analysis_jobs WHERE request_id='99500000-0000-4000-8000-000000000001';
 IF public.enterprise_api_quick_claim_current(j.id,j.claim_token) OR public.enterprise_api_finish_quick_job(j.id,j.claim_token,'{"analysis":"Do not publish","advisory_only":true}') IS DISTINCT FROM 'failed' OR EXISTS(SELECT 1 FROM public.decision_events WHERE workspace_id=j.decision_id AND event_type='agent_analysis') THEN RAISE EXCEPTION 'Revoked late result published';END IF;
 IF public.enterprise_api_read_quick_decision(repeat('a',64),j.request_id) IS NOT NULL THEN RAISE EXCEPTION 'Revoked read';END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=NULL WHERE key_digest=repeat('a',64);
SET LOCAL ROLE service_role;
DO $$
BEGIN
 PERFORM public.enterprise_api_start_quick_decision(repeat('a',64),'99500000-0000-4000-8000-000000000002','{"title":"Lost response","description":"Terminal recovery"}');
 PERFORM public.enterprise_api_claim_quick_job();
END $$;
RESET ROLE;
UPDATE public.enterprise_api_quick_analysis_jobs SET claimed_at=clock_timestamp()-interval '31 minutes' WHERE request_id='99500000-0000-4000-8000-000000000002';
SET LOCAL ROLE service_role;
DO $$
DECLARE j public.enterprise_api_quick_analysis_jobs%ROWTYPE;
BEGIN
 IF public.enterprise_api_recover_quick_jobs()<>1 THEN RAISE EXCEPTION 'Abandoned Quick job not recovered';END IF;
 SELECT * INTO j FROM public.enterprise_api_quick_analysis_jobs WHERE request_id='99500000-0000-4000-8000-000000000002';
 IF j.state IS DISTINCT FROM 'failed' OR j.input IS NOT NULL OR j.claim_token IS NOT NULL OR EXISTS(SELECT 1 FROM public.enterprise_api_claim_quick_job()) THEN RAISE EXCEPTION 'Recovery requeued ambiguous model call';END IF;
END $$;
RESET ROLE;
\i supabase/tests/enterprise_quick_scheduler_fixture.sql
ROLLBACK;
