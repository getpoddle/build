
-- Production-shaped metering fixture used only on disposable CI PostgreSQL.
ALTER TABLE public.enterprise_api_usage ADD PRIMARY KEY(account_id,product_code,period_start);
CREATE TABLE public.enterprise_api_requests(account_id uuid,key_id uuid,product_code text,request_id uuid,PRIMARY KEY(account_id,product_code,request_id));
CREATE TABLE public.enterprise_api_minute_usage(account_id uuid,product_code text,minute_start timestamptz,consumed integer,PRIMARY KEY(account_id,product_code,minute_start));
GRANT ALL ON public.enterprise_api_requests,public.enterprise_api_minute_usage TO service_role;
CREATE FUNCTION public.enterprise_api_authorize(p_digest text,p_product text) RETURNS TABLE(account_id uuid,key_id uuid,monthly_limit bigint) LANGUAGE sql STABLE AS $$
 SELECT k.account_id,k.id,e.monthly_limit FROM public.enterprise_api_keys k
 JOIN public.enterprise_api_key_scopes s ON s.key_id=k.id AND s.account_id=k.account_id AND s.product_code=p_product
 JOIN public.enterprise_api_entitlements e ON e.account_id=k.account_id AND e.product_code=p_product AND e.enabled AND now() BETWEEN e.valid_from AND e.valid_until
 JOIN public.enterprise_licences l ON l.account_id=k.account_id AND l.contract_id=e.contract_id AND l.status='active'
 WHERE k.key_digest=p_digest AND k.revoked_at IS NULL AND k.expires_at>now()
$$;
