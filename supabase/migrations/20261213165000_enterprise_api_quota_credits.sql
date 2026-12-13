BEGIN;
-- Explicit admin-approved credits only. Rate-limit counters are never refunded.
CREATE TABLE public.enterprise_api_quota_credits (
 account_id uuid NOT NULL, product_code text NOT NULL, request_id uuid NOT NULL,
 actor_id uuid NOT NULL, reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,product_code,request_id),
 FOREIGN KEY(account_id,product_code,request_id) REFERENCES public.enterprise_api_requests(account_id,product_code,request_id)
);
ALTER TABLE public.enterprise_api_quota_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_quota_credits FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.enterprise_api_admin_credit_failed(p_account uuid,p_product text,p_request uuid,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_month date; v_status text;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.enterprise_api_entitlements WHERE account_id=p_account AND product_code=p_product FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT date_trunc('month',created_at AT TIME ZONE 'UTC')::date INTO v_month FROM public.enterprise_api_requests WHERE account_id=p_account AND product_code=p_product AND request_id=p_request;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_product='war_room' THEN
 SELECT status INTO v_status FROM public.enterprise_api_war_room_sessions WHERE account_id=p_account AND request_id=p_request FOR UPDATE;
 ELSIF p_product='war_room_synthesis' THEN
 SELECT status INTO v_status FROM public.enterprise_api_synthesis_sessions WHERE account_id=p_account AND request_id=p_request FOR UPDATE;
 ELSE RETURN false; END IF;
 IF v_status IS DISTINCT FROM 'failed' THEN RETURN false; END IF;
 INSERT INTO public.enterprise_api_quota_credits(account_id,product_code,request_id,actor_id,reason) VALUES(p_account,p_product,p_request,auth.uid(),p_reason) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.enterprise_api_usage SET consumed=consumed-1 WHERE account_id=p_account AND product_code=p_product AND period_start=v_month AND consumed>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usage reconciliation unavailable'; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),'quota_credit:'||p_product||':'||p_request::text);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_credit_failed(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_credit_failed(uuid,text,uuid,text) TO authenticated;
COMMIT;
