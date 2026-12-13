BEGIN;
CREATE TABLE public.enterprise_api_provider_usage (
 account_id uuid NOT NULL, product_code text NOT NULL, request_id uuid NOT NULL,
 call_slot text NOT NULL CHECK(length(call_slot) BETWEEN 1 AND 100),
 provider text NOT NULL, model text NOT NULL,
 input_tokens bigint CHECK(input_tokens>=0), output_tokens bigint CHECK(output_tokens>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,product_code,request_id,call_slot),
 FOREIGN KEY(account_id,product_code,request_id) REFERENCES public.enterprise_api_requests(account_id,product_code,request_id)
);
ALTER TABLE public.enterprise_api_provider_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_provider_usage FROM PUBLIC,anon,authenticated,service_role;
GRANT INSERT,SELECT ON public.enterprise_api_provider_usage TO service_role;
CREATE FUNCTION public.enterprise_api_admin_usage_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) FROM (
 SELECT account_id,product_code,provider,model,count(*) AS provider_calls,sum(input_tokens) AS input_tokens,sum(output_tokens) AS output_tokens,count(*) FILTER(WHERE input_tokens IS NULL OR output_tokens IS NULL) AS unknown_usage
 FROM public.enterprise_api_provider_usage WHERE created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
 GROUP BY account_id,product_code,provider,model) s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_usage_summary() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_usage_summary() TO authenticated;
COMMIT;
