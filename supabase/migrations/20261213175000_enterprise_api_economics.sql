BEGIN;
CREATE FUNCTION public.enterprise_api_admin_economics()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) FROM (
 SELECT e.account_id,e.product_code,e.contract_id,n.currency,n.annual_price_minor,
 CASE WHEN n.currency='USD' THEN n.annual_price_minor::numeric/1200 ELSE NULL END AS monthly_quoted_usd,
 costs.estimated_usd,costs.unpriced_calls,costs.recorded_calls
 FROM public.enterprise_api_entitlements e
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id
 LEFT JOIN public.enterprise_api_negotiated_prices n ON n.account_id=e.account_id AND n.contract_id=e.contract_id AND n.product_code=e.product_code
 LEFT JOIN LATERAL (
 SELECT sum((u.input_tokens*p.input_usd_per_million+u.output_tokens*p.output_usd_per_million)/1000000) AS estimated_usd,
 count(*) FILTER(WHERE p.provider IS NULL OR u.input_tokens IS NULL OR u.output_tokens IS NULL) AS unpriced_calls,count(*) AS recorded_calls
 FROM public.enterprise_api_provider_usage u
 LEFT JOIN LATERAL (SELECT * FROM public.enterprise_api_provider_prices p WHERE p.provider=u.provider AND p.model=u.model AND p.effective_from<=u.created_at ORDER BY p.effective_from DESC LIMIT 1) p ON true
 WHERE u.account_id=e.account_id AND u.product_code=e.product_code AND u.created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
 ) costs ON true
 WHERE e.enabled AND e.valid_from<=now() AND e.valid_until>now() AND c.status='active' AND c.start_date<=(now() AT TIME ZONE 'UTC')::date AND c.end_date>=(now() AT TIME ZONE 'UTC')::date
 ) s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_economics() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_economics() TO authenticated;
COMMIT;
