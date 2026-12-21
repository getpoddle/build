BEGIN;
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; product text; actor uuid:='10000000-0000-4000-8000-000000000001'; i integer;
BEGIN
 INSERT INTO public.admins(id) VALUES(actor);
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','decision_assurance','delegation_of_authority');
 FOR i IN 1..2 LOOP
  a:=('20000000-0000-4000-8000-00000000000'||i)::uuid;o:=gen_random_uuid();c:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic agent test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  FOREACH product IN ARRAY ARRAY['decision_ledger','decision_assurance','delegation_of_authority'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,CASE WHEN product='delegation_of_authority' THEN 2 ELSE 10 END,now()-interval '1 hour',now()+interval '1 day',100);
  END LOOP;
  IF i=1 THEN
   k:=gen_random_uuid();
   INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,repeat('c',64),now()+interval '1 day');
   INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) SELECT k,a,unnest(ARRAY['decision_ledger','decision_assurance','delegation_of_authority']);
  END IF;
 END LOOP;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE a uuid:='20000000-0000-4000-8000-000000000001'; b uuid:='20000000-0000-4000-8000-000000000002'; scopes text[]:=ARRAY['decision_ledger','decision_assurance','delegation_of_authority']; grant_data jsonb:='{"agent_name":"Procurement agent","action_code":"erp.purchase_order.create","category":"financial","max_amount_minor":10000,"currency":"EUR","authority_reference":"Customer delegation DOC-1"}'; r jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_agent_grants','SELECT') OR has_table_privilege('anon','public.enterprise_api_action_requests','SELECT') OR has_function_privilege('authenticated','public.enterprise_api_request_action(text,uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_issue_agent_key(uuid,text,timestamptz,text[],uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Agent RPC or table exposure'; END IF;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000099',true);
 BEGIN
  PERFORM public.enterprise_api_issue_agent_key(a,repeat('d',64),now()+interval '12 hours',scopes,NULL,grant_data);
  RAISE EXCEPTION 'Non-admin issued agent';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.enterprise_api_admin_agent_grants(a);
  RAISE EXCEPTION 'Non-admin listed agents';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 BEGIN
  PERFORM public.enterprise_api_issue_agent_key(a,repeat('d',64),now()+interval '12 hours',ARRAY['decision_ledger'],NULL,grant_data);
  RAISE SQLSTATE 'PD099';
 EXCEPTION WHEN OTHERS THEN IF SQLSTATE='PD099' THEN RAISE EXCEPTION 'Missing agent scopes accepted'; END IF; END;
 r:=public.enterprise_api_issue_agent_key(a,repeat('a',64),now()+interval '12 hours',scopes,NULL,grant_data);
 IF r->>'mode' IS DISTINCT FROM 'review_required' OR r->>'agent_id' IS NULL THEN RAISE EXCEPTION 'Agent issuance failed'; END IF;
 r:=public.enterprise_api_issue_agent_key(b,repeat('b',64),now()+interval '12 hours',scopes,NULL,grant_data);
 IF jsonb_array_length(public.enterprise_api_admin_agent_grants(a))<>1 THEN RAISE EXCEPTION 'Agent listing incorrect'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE req uuid:=gen_random_uuid(); did uuid; r jsonb; s jsonb; usage_before jsonb; usage_after jsonb; a jsonb:=jsonb_build_object('action_code','erp.purchase_order.create','amount_minor',10000,'currency','EUR','external_reference','PO-1','action_digest',repeat('f',64));
BEGIN
 IF public.enterprise_api_agent_profile(repeat('c',64)) IS NOT NULL THEN RAISE EXCEPTION 'Ordinary key gained agent identity'; END IF;
 s:=public.enterprise_api_agent_profile(repeat('a',64));
 IF s->>'agent_name' IS DISTINCT FROM 'Procurement agent' OR s->>'max_amount_minor' IS DISTINCT FROM '10000' OR s?'authority_reference' THEN RAISE EXCEPTION 'Agent profile incorrect: %',s; END IF;
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Supplier purchase","description":"No application user","category":"financial"}');
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Registration failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 IF public.enterprise_api_request_action(repeat('b',64),req,did,a) IS NOT NULL OR public.enterprise_api_request_action(repeat('c',64),req,did,a) IS NOT NULL THEN RAISE EXCEPTION 'Foreign or ordinary credential accepted'; END IF;
 IF public.enterprise_api_request_action(repeat('a',64),req,did,a||'{"agent_id":"fake"}')->>'status' IS DISTINCT FROM 'invalid_input' OR public.enterprise_api_request_action(repeat('a',64),req,did,a||'{"amount_minor":0.1}')->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Caller privilege or invalid amount accepted'; END IF;
 r:=public.enterprise_api_request_action(repeat('a',64),req,did,a);
 IF r->>'status' IS DISTINCT FROM 'review_required' OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR r->>'agent_id' IS DISTINCT FROM s->>'agent_id' OR NOT (r->'reason_codes' @> '["BOUND_INDEPENDENT_APPROVAL_REQUIRED"]') THEN RAISE EXCEPTION 'Agent gate not fail-closed: %',r; END IF;
 IF public.enterprise_api_read_action_request(repeat('a',64),req) IS DISTINCT FROM r OR public.enterprise_api_read_action_request(repeat('b',64),req) IS NOT NULL OR public.enterprise_api_read_action_request(repeat('c',64),req) IS NOT NULL THEN RAISE EXCEPTION 'Request recovery isolation failed'; END IF;
 IF public.enterprise_api_request_action(repeat('a',64),req,did,a)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Replay accepted'; END IF;
 r:=public.enterprise_api_request_action(repeat('a',64),gen_random_uuid(),did,a||'{"action_code":"erp.wire.transfer","amount_minor":10001,"currency":"USD"}');
 IF r->>'status' IS DISTINCT FROM 'denied' OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR NOT (r->'reason_codes' @> '["ACTION_OUTSIDE_GRANT","CURRENCY_OUTSIDE_GRANT","AMOUNT_OUTSIDE_GRANT"]') THEN RAISE EXCEPTION 'Grant limits ignored: %',r; END IF;
 usage_before:=public.enterprise_api_read_access(repeat('a',64));
 r:=public.enterprise_api_request_action(repeat('a',64),gen_random_uuid(),did,a);
 IF r->>'status' IS DISTINCT FROM 'quota_exceeded' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Quota exceeded test failed: %',r; END IF;
 usage_after:=public.enterprise_api_read_access(repeat('a',64));
 IF usage_before->'capabilities' IS DISTINCT FROM usage_after->'capabilities' THEN RAISE EXCEPTION 'Partial quota charged'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_action_requests WHERE decision_id=did)<>2 OR (SELECT count(*) FROM public.decision_events WHERE workspace_id=did AND payload->>'action'='api_action_authorization_requested')<>2 THEN RAISE EXCEPTION 'Audit or replay mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN RAISE EXCEPTION 'Action changed lifecycle'; END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('a',64);
SET LOCAL ROLE service_role;
DO $$
BEGIN
 IF public.enterprise_api_agent_profile(repeat('a',64)) IS NOT NULL OR EXISTS(SELECT 1 FROM public.enterprise_api_action_requests r WHERE public.enterprise_api_read_action_request(repeat('a',64),r.request_id) IS NOT NULL) THEN RAISE EXCEPTION 'Revoked agent could read'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
