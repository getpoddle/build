BEGIN;
CREATE FUNCTION public.enterprise_api_admin_snapshot()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object(
 'products',(SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM public.enterprise_api_products p),
 'entitlements',(SELECT coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) FROM public.enterprise_api_entitlements e),
 'keys',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',k.id,'account_id',k.account_id,'created_at',k.created_at,'expires_at',k.expires_at,'revoked_at',k.revoked_at)),'[]'::jsonb) FROM public.enterprise_api_keys k),
 'scopes',(SELECT coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) FROM public.enterprise_api_key_scopes s),
 'usage',(SELECT coalesce(jsonb_agg(to_jsonb(u)),'[]'::jsonb) FROM public.enterprise_api_usage u WHERE period_start >= (date_trunc('month',now() AT TIME ZONE 'UTC')-interval '2 months')::date));
END $$;
CREATE FUNCTION public.enterprise_api_admin_set_product(p_code text,p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 UPDATE public.enterprise_api_products SET enabled=p_enabled WHERE code=p_code;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown product'; END IF;
 INSERT INTO public.enterprise_api_audit_logs(actor_id,action) VALUES(auth.uid(),'product:'||p_code||':'||p_enabled::text);
END $$;
CREATE FUNCTION public.enterprise_api_admin_set_entitlement(p_account uuid,p_contract uuid,p_product text,p_enabled boolean,p_limit bigint,p_from timestamptz,p_until timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_enabled AND NOT EXISTS(SELECT 1 FROM public.enterprise_contracts c JOIN public.enterprise_accounts a ON a.id=c.account_id WHERE c.id=p_contract AND c.account_id=p_account AND c.status='active' AND a.status='active' AND c.start_date IS NOT NULL AND c.end_date IS NOT NULL AND p_from >= (c.start_date::timestamp AT TIME ZONE 'UTC') AND p_until <= ((c.end_date+1)::timestamp AT TIME ZONE 'UTC')) THEN
 RAISE EXCEPTION 'Active matching contract and valid dates required'; END IF;
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until)
 VALUES(p_account,p_contract,p_product,p_enabled,p_limit,p_from,p_until)
 ON CONFLICT(account_id,product_code) DO UPDATE SET contract_id=excluded.contract_id,enabled=excluded.enabled,monthly_limit=excluded.monthly_limit,valid_from=excluded.valid_from,valid_until=excluded.valid_until;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,auth.uid(),'entitlement:'||p_product||':'||p_enabled::text);
END $$;
CREATE FUNCTION public.enterprise_api_admin_revoke(p_key uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_account uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE id=p_key AND revoked_at IS NULL RETURNING account_id INTO v_account;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(v_account,auth.uid(),'key_revoked');
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_snapshot(),public.enterprise_api_admin_set_product(text,boolean),public.enterprise_api_admin_set_entitlement(uuid,uuid,text,boolean,bigint,timestamptz,timestamptz),public.enterprise_api_admin_revoke(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_snapshot(),public.enterprise_api_admin_set_product(text,boolean),public.enterprise_api_admin_set_entitlement(uuid,uuid,text,boolean,bigint,timestamptz,timestamptz),public.enterprise_api_admin_revoke(uuid) TO authenticated;
COMMIT;
