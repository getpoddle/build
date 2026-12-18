BEGIN;
CREATE TRIGGER fixture_workspace_guard BEFORE INSERT OR UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.guard_workspace_organization();
CREATE TRIGGER fixture_workspace_log AFTER INSERT ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.log_workspace_creation();
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; d text; product text;
BEGIN
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('war_room','decision_ledger');
 FOREACH d IN ARRAY ARRAY[repeat('a',64),repeat('b',64),repeat('c',64)] LOOP
  a:=gen_random_uuid();o:=gen_random_uuid();c:=gen_random_uuid();k:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic orchestration test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
  FOREACH product IN ARRAY ARRAY['decision_ledger','war_room'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,CASE WHEN d=repeat('c',64) AND product='war_room' THEN false ELSE true END,10,now()-interval '1 hour',now()+interval '1 day',100);
   INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,product);
  END LOOP;
 END LOOP;
 -- Exhaust b's War Room quota without touching its Decision Ledger usage.
 FOR i IN 1..10 LOOP
  IF public.enterprise_api_reserve_request(repeat('b',64),'war_room',gen_random_uuid())->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'quota fixture failed'; END IF;
 END LOOP;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; s jsonb; req uuid:=gen_random_uuid(); denied uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); did uuid; j public.enterprise_api_war_room_jobs%ROWTYPE; inp jsonb:='{"title":"Integrated test","description":"No application user"}';
BEGIN
 IF has_function_privilege('authenticated','public.enterprise_api_start_decision_analysis(text,uuid,jsonb)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_read_decision_analysis(text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'RPC exposure'; END IF;
 r:=public.enterprise_api_start_decision_analysis(repeat('c',64),denied,inp);
 IF r->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'missing scope or entitlement accepted'; END IF;
 r:=public.enterprise_api_start_decision_analysis(repeat('b',64),q,inp);
 IF r->>'status' IS DISTINCT FROM 'quota_exceeded' THEN RAISE EXCEPTION 'expected quota rejection: %',r; END IF;
 IF EXISTS(SELECT 1 FROM public.workspaces WHERE api_registration_request_id IN (q,denied)) OR EXISTS(SELECT 1 FROM public.enterprise_api_requests WHERE request_id IN (q,denied)) THEN RAISE EXCEPTION 'partial registrations or charges persisted'; END IF;
 r:=public.enterprise_api_start_decision_analysis(repeat('a',64),req,inp);
 IF r->>'status' IS DISTINCT FROM 'running' THEN RAISE EXCEPTION 'workflow start failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.workspaces WHERE id=did AND owner_id IS NULL AND source='api') OR NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN RAISE EXCEPTION 'registration missing'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id=req)<>2 THEN RAISE EXCEPTION 'incorrect quota accounting'; END IF;
 IF public.enterprise_api_start_decision_analysis(repeat('a',64),req,inp)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'duplicate accepted'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id=req)<>2 THEN RAISE EXCEPTION 'duplicate billed'; END IF;
 IF public.enterprise_api_read_decision_analysis(repeat('b',64),req) IS NOT NULL THEN RAISE EXCEPTION 'cross-tenant read'; END IF;
 s:=public.enterprise_api_read_decision_analysis(repeat('a',64),req);
 IF s->>'status' IS DISTINCT FROM 'running' THEN RAISE EXCEPTION 'recovery not running'; END IF;
 SELECT * INTO j FROM public.enterprise_api_claim_war_room_job();
 IF j.session_id IS DISTINCT FROM (r->>'session_id')::uuid THEN RAISE EXCEPTION 'queue not linked'; END IF;
 IF NOT public.enterprise_api_finish_war_room_job(j.session_id,j.claim_token,'{"synthesis":{"executive_summary":"Synthetic analysis"}}') THEN RAISE EXCEPTION 'completion failed'; END IF;
 s:=public.enterprise_api_read_decision_analysis(repeat('a',64),req);
 IF s->>'status' IS DISTINCT FROM 'completed' OR s->>'analysis_recorded' IS DISTINCT FROM 'true' OR s->>'authorization_status' IS DISTINCT FROM 'not_evaluated' THEN RAISE EXCEPTION 'incorrect recovery: %',s; END IF;
END $$;
RESET ROLE;
ROLLBACK;
