BEGIN;
CREATE FUNCTION public.enterprise_api_admin_set_rate(p_account uuid,p_product text,p_rate integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_rate IS NULL OR p_rate NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Invalid rate'; END IF;
 UPDATE public.enterprise_api_entitlements SET requests_per_minute=p_rate WHERE account_id=p_account AND product_code=p_product;
 IF NOT FOUND THEN RAISE EXCEPTION 'Entitlement not found'; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),'rate_limit:'||p_product||':'||p_rate::text);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_set_rate(uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_set_rate(uuid,text,integer) TO authenticated;
COMMIT;
