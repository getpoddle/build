BEGIN;
ALTER TABLE public.enterprise_api_entitlements ADD COLUMN requests_per_minute integer NOT NULL DEFAULT 30 CHECK(requests_per_minute BETWEEN 1 AND 10000);
CREATE TABLE public.enterprise_api_minute_usage (
 account_id uuid NOT NULL, product_code text NOT NULL, minute_start timestamptz NOT NULL,
 consumed integer NOT NULL DEFAULT 0 CHECK(consumed>=0),
 PRIMARY KEY(account_id,product_code,minute_start),
 FOREIGN KEY(account_id,product_code) REFERENCES public.enterprise_api_entitlements(account_id,product_code)
);
ALTER TABLE public.enterprise_api_minute_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_minute_usage FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.enterprise_api_reserve_request(p_digest text,p_product text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_account uuid; v_key uuid; v_limit bigint; v_rate integer; v_month date; v_minute timestamptz; v_used bigint; v_fast integer;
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
 INSERT INTO public.enterprise_api_requests(account_id,key_id,product_code,request_id) VALUES(v_account,v_key,p_product,p_request);
 INSERT INTO public.enterprise_api_usage(account_id,product_code,period_start,consumed) VALUES(v_account,p_product,v_month,1)
 ON CONFLICT(account_id,product_code,period_start) DO UPDATE SET consumed=public.enterprise_api_usage.consumed+1;
 INSERT INTO public.enterprise_api_minute_usage(account_id,product_code,minute_start,consumed) VALUES(v_account,p_product,v_minute,1)
 ON CONFLICT(account_id,product_code,minute_start) DO UPDATE SET consumed=public.enterprise_api_minute_usage.consumed+1;
 RETURN jsonb_build_object('status','accepted','account_id',v_account,'key_id',v_key,'remaining',v_limit-coalesce(v_used,0)-1);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_reserve_request(text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_reserve_request(text,text,uuid) TO service_role;
COMMIT;
