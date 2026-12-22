-- Disposable fixture for the existing provider-cost and administrator schema.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE public.admins(id uuid PRIMARY KEY);
CREATE TABLE public.enterprise_api_provider_prices(provider text,model text,effective_from timestamptz,input_usd_per_million numeric,output_usd_per_million numeric,PRIMARY KEY(provider,model,effective_from));
CREATE TABLE public.enterprise_api_provider_usage(account_id uuid,product_code text,provider text,model text,input_tokens bigint,output_tokens bigint,created_at timestamptz DEFAULT now());
CREATE FUNCTION public.enterprise_api_admin_cost_summary() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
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
REVOKE ALL ON FUNCTION public.enterprise_api_admin_cost_summary() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_cost_summary() TO authenticated;
