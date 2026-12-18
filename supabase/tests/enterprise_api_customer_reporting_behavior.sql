BEGIN;
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; d text; product text;
BEGIN
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','outcome_intelligence');
 FOREACH d IN ARRAY ARRAY[repeat('a',64),repeat('b',64)] LOOP
  a:=gen_random_uuid();o:=gen_random_uuid();c:=gen_random_uuid();k:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic reporting test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
  FOREACH product IN ARRAY ARRAY['decision_ledger','outcome_intelligence'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,10,now()-interval '1 hour',now()+interval '1 day',100);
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
DECLARE r jsonb; s jsonb; req uuid:=gen_random_uuid(); did uuid; inp jsonb:='{"observation":"Observed result","lessons_learned":"Reported lesson"}';
BEGIN
 IF has_function_privilege('authenticated','public.enterprise_api_report_outcome(text,uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_read_access(text)','EXECUTE') THEN RAISE EXCEPTION 'RPC exposure'; END IF;
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test","description":"No application user"}');
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'registration failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 r:=public.enterprise_api_read_access(repeat('c',64));
 IF r->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(r->'capabilities')<>1 OR r->'capabilities'->0->>'code' IS DISTINCT FROM 'outcome_intelligence' OR r::text LIKE '%'||repeat('c',64)||'%' THEN RAISE EXCEPTION 'access summary exposed wrong scope or credential'; END IF;
 r:=public.enterprise_api_report_outcome(repeat('b',64),req,did,inp);
 IF r->>'status' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'foreign outcome write'; END IF;
 r:=public.enterprise_api_report_outcome(repeat('c',64),req,did,inp||'{"review_status":"verified"}'::jsonb);
 IF r->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'caller verification accepted'; END IF;
 r:=public.enterprise_api_report_outcome(repeat('c',64),req,did,inp);
 IF r->>'status' IS DISTINCT FROM 'recorded' OR r->>'review_status' IS DISTINCT FROM 'customer_reported_unverified' THEN RAISE EXCEPTION 'report failed: %',r; END IF;
 IF public.enterprise_api_report_outcome(repeat('c',64),req,did,inp)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'duplicate write accepted'; END IF;
 IF public.enterprise_api_read_reported_outcomes(repeat('b',64),did,0,100) IS NOT NULL THEN RAISE EXCEPTION 'foreign outcome read'; END IF;
 s:=public.enterprise_api_read_reported_outcomes(repeat('c',64),did,0,100);
 IF jsonb_array_length(s->'reports')<>1 OR s->'reports'->0->>'observation' IS DISTINCT FROM 'Observed result' THEN RAISE EXCEPTION 'report recovery failed'; END IF;
 s:=public.enterprise_api_read_access(repeat('c',64));
 IF s->'capabilities'->0->>'consumed' IS DISTINCT FROM '2' OR s->'capabilities'->0->>'remaining' IS DISTINCT FROM '8' THEN RAISE EXCEPTION 'usage accounting incorrect: %',s; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN RAISE EXCEPTION 'outcome changed decision lifecycle'; END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('c',64);
SET LOCAL ROLE service_role;
DO $$
BEGIN
 IF public.enterprise_api_read_access(repeat('c',64)) IS NOT NULL THEN RAISE EXCEPTION 'revoked key introspection'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
