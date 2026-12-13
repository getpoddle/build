BEGIN;
CREATE FUNCTION public.enterprise_api_admin_developers(p_account uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',d.user_id,'email',u.email,'created_at',d.created_at)),'[]'::jsonb) FROM public.enterprise_api_developers d JOIN auth.users u ON u.id=d.user_id WHERE d.account_id=p_account);
END $$;
CREATE FUNCTION public.enterprise_api_developer_keys() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('account_id',k.account_id,'id',k.id,'expires_at',k.expires_at,'revoked_at',k.revoked_at,'products',(SELECT coalesce(jsonb_agg(s.product_code),'[]'::jsonb) FROM public.enterprise_api_key_scopes s WHERE s.key_id=k.id AND s.account_id=k.account_id))),'[]'::jsonb) FROM public.enterprise_api_keys k JOIN public.enterprise_api_developers d ON d.account_id=k.account_id JOIN public.enterprise_accounts a ON a.id=k.account_id WHERE d.user_id=auth.uid() AND a.status='active');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_developers(uuid),public.enterprise_api_developer_keys() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_developers(uuid),public.enterprise_api_developer_keys() TO authenticated;
COMMIT;
