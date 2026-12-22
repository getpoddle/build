
BEGIN;
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.enterprise_api_configure_standard_plans(text,text,text)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_checkout_usage(text)','EXECUTE') OR has_table_privilege('authenticated','public.enterprise_api_governance_pool_usage','SELECT') THEN RAISE EXCEPTION 'commercial privilege leak';END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE product text;plan uuid;attempt uuid;account uuid;g bigint;req uuid:=gen_random_uuid();d text:=repeat('f',64);s text:=repeat('a',64);r jsonb;
BEGIN
 FOREACH product IN ARRAY ARRAY['decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','quick_analysis','war_room'] LOOP
 INSERT INTO public.enterprise_api_products VALUES(product,product,true,true); END LOOP;
 PERFORM public.enterprise_api_configure_standard_plans('price_TestDev','price_TestBiz','price_TestEnt');
 IF (SELECT count(*) FROM public.enterprise_api_checkout_plans WHERE NOT enabled AND (commercial_code,amount_minor,governance_limit) IN (('developer',9900,1000),('business',49900,10000),('enterprise',150000,50000)))<>3 THEN RAISE EXCEPTION 'price mismatch';END IF;
 IF (SELECT count(*) FROM public.enterprise_api_checkout_plan_products p JOIN public.enterprise_api_checkout_plans c ON c.id=p.plan_id WHERE (c.commercial_code,p.product_code,p.monthly_limit) IN (('developer','quick_analysis',25),('developer','war_room',5),('business','quick_analysis',250),('business','war_room',50),('enterprise','quick_analysis',1000),('enterprise','war_room',250)))<>6 THEN RAISE EXCEPTION 'AI quota mismatch';END IF;
 PERFORM public.enterprise_console_begin('plans@example.invalid','Plan Co',repeat('1',64));PERFORM public.enterprise_console_verify(repeat('1',64),s);
 SELECT id INTO account FROM public.enterprise_accounts WHERE primary_contact_email='plans@example.invalid';
 IF public.enterprise_api_checkout_catalogue(s)<>'[]'::jsonb THEN RAISE EXCEPTION 'disabled plan advertised';END IF;
 UPDATE public.enterprise_api_checkout_plans SET enabled=true WHERE commercial_code='developer' RETURNING id INTO plan;
 r:=public.enterprise_api_checkout_catalogue(s)->0;
 IF r->>'governance_limit'<>'1000' OR r->>'quick_limit'<>'25' OR r->>'war_limit'<>'5' THEN RAISE EXCEPTION 'catalogue limits missing';END IF;
 r:=public.enterprise_api_checkout_prepare(s,plan);attempt:=(r->>'attempt_id')::uuid;
 IF r->>'commercial_code'<>'developer' OR r->>'governance_limit'<>'1000' THEN RAISE EXCEPTION 'immutable quota missing';END IF;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_TestDev','cus_TestDev','evt_TestDev');
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_TestDev','sub_TestDev','cus_TestDev','price_TestDev','USD',9900,true,false,now()-interval '1 hour',now()+interval '29 days')<>'active' THEN RAISE EXCEPTION 'paid provisioning failed';END IF;
 IF public.enterprise_console_issue_key(s,d,ARRAY['decision_ledger','decision_trail','quick_analysis','war_room']) IS NULL THEN RAISE EXCEPTION 'credential unavailable';END IF;
 INSERT INTO public.enterprise_api_governance_pool_usage VALUES(account,date_trunc('month',now() AT TIME ZONE 'UTC')::date,999);
 r:=public.enterprise_api_reserve_request(d,'decision_ledger',req);
 IF r->>'status'<>'accepted' OR r->>'remaining'<>'0' THEN RAISE EXCEPTION 'last pool unit: %',r;END IF;
 IF public.enterprise_api_reserve_request(d,'decision_ledger',req)->>'status'<>'duplicate' THEN RAISE EXCEPTION 'duplicate';END IF;
 IF public.enterprise_api_reserve_request(d,'decision_trail',gen_random_uuid())->>'status'<>'quota_exceeded' THEN RAISE EXCEPTION 'cross-product pool bypass';END IF;
 IF public.enterprise_api_reserve_request(d,'quick_analysis',gen_random_uuid())->>'status'<>'accepted' OR public.enterprise_api_reserve_request(d,'war_room',gen_random_uuid())->>'status'<>'accepted' THEN RAISE EXCEPTION 'separate AI limits';END IF;
 r:=public.enterprise_api_checkout_usage(s);
 IF r->>'governance_used'<>'1000' OR r->>'quick_used'<>'1' OR r->>'war_used'<>'1' THEN RAISE EXCEPTION 'usage summary mismatch: %',r;END IF;
 IF public.enterprise_api_checkout_usage(repeat('b',64)) IS NOT NULL THEN RAISE EXCEPTION 'cross-tenant usage';END IF;
END $$;
ROLLBACK;
