BEGIN;
CREATE TABLE public.enterprise_api_provider_prices (
 provider text NOT NULL, model text NOT NULL, effective_from timestamptz NOT NULL,
 input_usd_per_million numeric(18,8) NOT NULL CHECK(input_usd_per_million>=0),
 output_usd_per_million numeric(18,8) NOT NULL CHECK(output_usd_per_million>=0),
 PRIMARY KEY(provider,model,effective_from)
);
ALTER TABLE public.enterprise_api_provider_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_provider_prices FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.enterprise_api_admin_set_provider_price(p_provider text,p_model text,p_from timestamptz,p_input numeric,p_output numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_provider NOT IN ('anthropic','openai') OR length(trim(p_model)) NOT BETWEEN 1 AND 120 OR p_from IS NULL OR p_input IS NULL OR p_output IS NULL OR p_input<0 OR p_output<0 OR p_input>100000 OR p_output>100000 THEN RAISE EXCEPTION 'Invalid pricing'; END IF;
 INSERT INTO public.enterprise_api_provider_prices VALUES(p_provider,p_model,p_from,p_input,p_output);
 INSERT INTO public.enterprise_api_audit_logs(actor_id,action) VALUES(auth.uid(),'provider_price_added:'||p_provider||':'||p_model);
END $$;
CREATE FUNCTION public.enterprise_api_admin_cost_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) FROM (
 SELECT u.account_id,u.product_code,u.provider,u.model,count(*) AS recorded_calls,
 count(*) FILTER(WHERE p.provider IS NULL OR u.input_tokens IS NULL OR u.output_tokens IS NULL) AS unpriced_calls,
 sum((u.input_tokens*p.input_usd_per_million+u.output_tokens*p.output_usd_per_million)/1000000) AS estimated_usd
 FROM public.enterprise_api_provider_usage u
 LEFT JOIN LATERAL (SELECT * FROM public.enterprise_api_provider_prices p WHERE p.provider=u.provider AND p.model=u.model AND p.effective_from<=u.created_at ORDER BY p.effective_from DESC LIMIT 1) p ON true
 WHERE u.created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
 GROUP BY u.account_id,u.product_code,u.provider,u.model) s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_set_provider_price(text,text,timestamptz,numeric,numeric),public.enterprise_api_admin_cost_summary() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_set_provider_price(text,text,timestamptz,numeric,numeric),public.enterprise_api_admin_cost_summary() TO authenticated;
COMMIT;
