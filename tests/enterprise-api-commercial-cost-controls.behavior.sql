BEGIN;
DO $$ DECLARE a uuid; c uuid; l uuid; p uuid; BEGIN
 IF has_function_privilege('anon','public.enterprise_api_admin_subscription_costs()','EXECUTE') THEN RAISE EXCEPTION 'anonymous privilege leak';END IF;
 IF (SELECT count(*) FROM public.enterprise_api_provider_prices)<>3 THEN RAISE EXCEPTION 'price bootstrap missing'; END IF;
 INSERT INTO public.admins VALUES('00000000-0000-4000-8000-000000000001');
 INSERT INTO public.enterprise_accounts(legal_company_name,status) VALUES('Synthetic cost account','active') RETURNING id INTO a;
 INSERT INTO public.enterprise_contracts(account_id,status,start_date,end_date) VALUES(a,'active',current_date-1,current_date+30) RETURNING id INTO c;
 INSERT INTO public.enterprise_licences(account_id,contract_id,status) VALUES(a,c,'active') RETURNING id INTO l;
 INSERT INTO public.enterprise_api_checkout_plans(name,commercial_code,governance_limit,stripe_price,currency,amount_minor,billing_interval,max_workspaces,ai_session_limit) VALUES('Developer','developer',1000,'price_TestMonitor','USD',9900,'month',1000,30) RETURNING id INTO p;
 INSERT INTO public.enterprise_api_checkout_attempts(account_id,plan_id,plan_snapshot,state,contract_id,licence_id)
 VALUES(a,p,'{"commercial_code":"developer","amount_minor":9900,"currency":"USD","interval":"month"}','bound',c,l);
 INSERT INTO public.enterprise_api_provider_usage(account_id,product_code,provider,model,input_tokens,output_tokens,created_at)
 VALUES(a,'war_room','anthropic','claude-sonnet-5',0,3000000,greatest(now(),'2026-12-22T00:00:00Z'::timestamptz)),
 (a,'quick_analysis','openai','unknown_model',10,10,now());
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 BEGIN PERFORM public.enterprise_api_admin_subscription_costs();RAISE EXCEPTION 'non-admin read succeeded';EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ DECLARE r jsonb;BEGIN
 r:=public.enterprise_api_admin_subscription_costs()->0;
 IF r->>'cost_status' IS DISTINCT FROM 'critical' OR (r->>'estimated_ai_usd')::numeric IS DISTINCT FROM 30 OR r->>'unpriced_calls' IS DISTINCT FROM '1' OR (r->>'monthly_subscription_usd')::numeric IS DISTINCT FROM 99 THEN RAISE EXCEPTION 'cost alert mismatch: %',r;END IF;
END $$;
ROLLBACK;
