-- Install after the console and billing review schemas, before enabling any standard plan.
-- Reservation implementation verified against Frankfurt on 2026-12-22; compare before applying.
CREATE TABLE public.enterprise_api_governance_pool_usage(
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id),period_start date NOT NULL,
 consumed bigint NOT NULL CHECK(consumed>=0),PRIMARY KEY(account_id,period_start)
);
ALTER TABLE public.enterprise_api_governance_pool_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_governance_pool_usage FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.enterprise_api_governance_pool_usage TO service_role;

CREATE OR REPLACE FUNCTION public.enterprise_api_reserve_request(p_digest text, p_product text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_account uuid; v_key uuid; v_limit bigint; v_rate integer; v_month date; v_minute timestamptz; v_used bigint; v_fast integer; v_pool bigint; v_pool_used bigint;
BEGIN
 IF p_request IS NULL OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 SELECT a.account_id,a.key_id,a.monthly_limit INTO v_account,v_key,v_limit FROM public.enterprise_api_authorize(p_digest,p_product) a;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 -- Serialize reservations per customer/product and recheck after waiting.
 SELECT e.requests_per_minute INTO v_rate FROM public.enterprise_api_entitlements e WHERE e.account_id=v_account AND e.product_code=p_product FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 SELECT a.monthly_limit INTO v_limit FROM public.enterprise_api_authorize(p_digest,p_product) a WHERE a.account_id=v_account AND a.key_id=v_key;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_requests r WHERE r.account_id=v_account AND r.product_code=p_product AND r.request_id=p_request) THEN RETURN jsonb_build_object('status','duplicate'); END IF;
 v_month:=date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC')::date;
 v_minute:=date_trunc('minute',clock_timestamp());
 SELECT consumed INTO v_used FROM public.enterprise_api_usage WHERE account_id=v_account AND product_code=p_product AND period_start=v_month;
 SELECT consumed INTO v_fast FROM public.enterprise_api_minute_usage WHERE account_id=v_account AND product_code=p_product AND minute_start=v_minute;
 IF coalesce(v_used,0)>=v_limit THEN RETURN jsonb_build_object('status','quota_exceeded'); END IF;
 IF coalesce(v_fast,0)>=v_rate THEN RETURN jsonb_build_object('status','rate_limited'); END IF;
 -- A single atomic counter for all licensed governance operations. Existing manually contracted customers are unaffected.
 IF p_product NOT IN ('quick_analysis','war_room') THEN
  SELECT (t.plan_snapshot->>'governance_limit')::bigint INTO v_pool FROM public.enterprise_api_checkout_attempts t WHERE t.account_id=v_account AND t.state='bound' AND t.contract_id IS NOT NULL AND t.plan_snapshot->>'commercial_code' IS NOT NULL;
  IF v_pool IS NOT NULL THEN
   INSERT INTO public.enterprise_api_governance_pool_usage AS u(account_id,period_start,consumed) VALUES(v_account,v_month,1)
   ON CONFLICT(account_id,period_start) DO UPDATE SET consumed=u.consumed+1 WHERE u.consumed<v_pool RETURNING consumed INTO v_pool_used;
   IF NOT FOUND THEN RETURN jsonb_build_object('status','quota_exceeded'); END IF;
  END IF;
 END IF;
 INSERT INTO public.enterprise_api_requests(account_id,key_id,product_code,request_id) VALUES(v_account,v_key,p_product,p_request);
 INSERT INTO public.enterprise_api_usage(account_id,product_code,period_start,consumed) VALUES(v_account,p_product,v_month,1)
 ON CONFLICT(account_id,product_code,period_start) DO UPDATE SET consumed=public.enterprise_api_usage.consumed+1;
 INSERT INTO public.enterprise_api_minute_usage(account_id,product_code,minute_start,consumed) VALUES(v_account,p_product,v_minute,1)
 ON CONFLICT(account_id,product_code,minute_start) DO UPDATE SET consumed=public.enterprise_api_minute_usage.consumed+1;
 RETURN jsonb_build_object('status','accepted','account_id',v_account,'key_id',v_key,'remaining',least(v_limit-coalesce(v_used,0)-1,coalesce(v_pool-v_pool_used,v_limit)));
END $function$
;

REVOKE ALL ON FUNCTION public.enterprise_api_reserve_request(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_reserve_request(text,text,uuid) TO service_role;

-- Server/operator-only registration. Real Stripe Price IDs required; disabled by default.
-- Once configured, never mutate an existing commercial plan; its sold entitlements are immutable snapshots.
CREATE FUNCTION public.enterprise_api_configure_standard_plans(p_developer text,p_business text,p_enterprise text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p record; product text; plan uuid; quota bigint;
BEGIN
 IF p_developer IS NULL OR p_business IS NULL OR p_enterprise IS NULL OR
 p_developer !~ '^price_[A-Za-z0-9]+$' OR p_business !~ '^price_[A-Za-z0-9]+$' OR p_enterprise !~ '^price_[A-Za-z0-9]+$' OR
 p_developer=p_business OR p_developer=p_enterprise OR p_business=p_enterprise THEN RAISE EXCEPTION 'Three distinct Stripe Price IDs required'; END IF;
 FOR p IN SELECT * FROM (VALUES
 ('developer','Developer',p_developer,9900,1000,25,5,30),
 ('business','Business',p_business,49900,10000,250,50,60),
 ('enterprise','Enterprise',p_enterprise,150000,50000,1000,250,120)
 ) AS v(code,name,price,amount,governance,quick,war,rpm) LOOP
  INSERT INTO public.enterprise_api_checkout_plans(name,commercial_code,governance_limit,stripe_price,currency,amount_minor,billing_interval,max_workspaces,ai_session_limit,enabled)
  VALUES(p.name,p.code,p.governance,p.price,'USD',p.amount,'month',p.governance,p.quick+p.war,false)
  RETURNING id INTO plan;
  FOREACH product IN ARRAY ARRAY['decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','quick_analysis','war_room'] LOOP
   IF product='governance_report' AND p.code='developer' THEN CONTINUE; END IF;
   quota:=CASE product WHEN 'quick_analysis' THEN p.quick WHEN 'war_room' THEN p.war ELSE p.governance END;
   INSERT INTO public.enterprise_api_checkout_plan_products(plan_id,product_code,monthly_limit,requests_per_minute) VALUES(plan,product,quota,p.rpm);
  END LOOP;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_configure_standard_plans(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_configure_standard_plans(text,text,text) TO service_role;

-- Only a verified developer session can read its own commercial allowance.
CREATE FUNCTION public.enterprise_api_checkout_usage(p_session text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('commercial_code',t.plan_snapshot->>'commercial_code','period_start',date_trunc('month',now() AT TIME ZONE 'UTC')::date,
 'governance_limit',(t.plan_snapshot->>'governance_limit')::bigint,'governance_used',coalesce(g.consumed,0),
 'quick_limit',(SELECT (p->>'monthly_limit')::bigint FROM jsonb_array_elements(t.plan_snapshot->'products') p WHERE p->>'code'='quick_analysis'),
 'quick_used',coalesce((SELECT consumed FROM public.enterprise_api_usage WHERE account_id=t.account_id AND period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date AND product_code='quick_analysis'),0),
 'war_limit',(SELECT (p->>'monthly_limit')::bigint FROM jsonb_array_elements(t.plan_snapshot->'products') p WHERE p->>'code'='war_room'),
 'war_used',coalesce((SELECT consumed FROM public.enterprise_api_usage WHERE account_id=t.account_id AND period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date AND product_code='war_room'),0))
 FROM public.enterprise_developer_console_sessions s
 JOIN public.enterprise_developer_console_accounts d ON d.email=s.email
 JOIN public.enterprise_api_checkout_attempts t ON t.account_id=d.account_id AND t.state='bound' AND t.contract_id IS NOT NULL
 LEFT JOIN public.enterprise_api_governance_pool_usage g ON g.account_id=t.account_id AND g.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date
 WHERE s.digest=p_session AND s.expires_at>now() AND t.plan_snapshot->>'commercial_code' IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_checkout_usage(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_checkout_usage(text) TO service_role;
