-- Review candidate: install only after Frankfurt standard plan and existing provider-cost schemas.
-- Public model list prices observed on 2026-12-22; never overwrite negotiated/effective prices.
INSERT INTO public.enterprise_api_provider_prices(provider,model,effective_from,input_usd_per_million,output_usd_per_million)
SELECT v.provider,v.model,'2026-12-22T00:00:00Z'::timestamptz,v.input_rate,v.output_rate
FROM (VALUES ('anthropic','claude-sonnet-5',2.0,10.0),('anthropic','claude-sonnet-4-5',3.0,15.0),('openai','gpt-5.6-luna',0.2,1.2)) v(provider,model,input_rate,output_rate)
WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_provider_prices p WHERE p.provider=v.provider AND p.model=v.model)
ON CONFLICT DO NOTHING;

-- Uses the same admin authorization and historical effective price calculation as the existing cost screen.
-- This is a cost-monitoring estimate, not recognized revenue, profit or a Stripe settlement.
CREATE FUNCTION public.enterprise_api_admin_subscription_costs() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (WITH totals AS (
  SELECT x.account_id,sum(x.recorded_calls)::bigint AS recorded_calls,sum(x.unpriced_calls)::bigint AS unpriced_calls,sum(x.estimated_usd) AS cost
  FROM jsonb_to_recordset(public.enterprise_api_admin_cost_summary()) AS x(account_id uuid,recorded_calls bigint,unpriced_calls bigint,estimated_usd numeric)
  GROUP BY x.account_id
 ), plans AS (
  SELECT t.account_id,t.plan_snapshot->>'commercial_code' AS plan,
   (t.plan_snapshot->>'amount_minor')::numeric/100 AS monthly_subscription_usd,
   coalesce(u.recorded_calls,0) AS recorded_calls,coalesce(u.unpriced_calls,0) AS unpriced_calls,
   CASE WHEN coalesce(u.recorded_calls,0)=0 THEN 0::numeric ELSE u.cost END AS estimated_ai_usd
  FROM public.enterprise_api_checkout_attempts t
  JOIN public.enterprise_contracts c ON c.id=t.contract_id AND c.account_id=t.account_id
  JOIN public.enterprise_accounts a ON a.id=t.account_id
  LEFT JOIN totals u ON u.account_id=t.account_id
  WHERE t.state='bound' AND t.plan_snapshot->>'commercial_code' IN ('developer','business','enterprise')
   AND t.plan_snapshot->>'currency'='USD' AND t.plan_snapshot->>'interval'='month'
   AND c.status='active' AND a.status='active'
   AND c.start_date<=(now() AT TIME ZONE 'UTC')::date AND c.end_date>=(now() AT TIME ZONE 'UTC')::date
 ), summary AS (
  SELECT *, round(100*estimated_ai_usd/nullif(monthly_subscription_usd,0),2) AS cost_percent,
   CASE WHEN estimated_ai_usd>=monthly_subscription_usd*0.25 THEN 'critical'
        WHEN estimated_ai_usd>=monthly_subscription_usd*0.15 THEN 'warning'
        WHEN unpriced_calls>0 OR estimated_ai_usd IS NULL THEN 'incomplete'
        WHEN recorded_calls=0 THEN 'no_usage' ELSE 'normal' END AS cost_status
  FROM plans
 )
 SELECT coalesce(jsonb_agg(to_jsonb(summary) ORDER BY cost_percent DESC NULLS LAST,account_id),'[]'::jsonb) FROM summary);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_subscription_costs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_subscription_costs() TO authenticated;
