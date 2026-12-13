BEGIN;
-- Admin-only issuance and atomic rotation. Digest is supplied by trusted
-- server code after generating 32 random bytes; raw keys never enter SQL.
CREATE FUNCTION public.enterprise_api_issue_key(p_account uuid,p_digest text,p_expires timestamptz,p_products text[],p_rotate uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_actor uuid := auth.uid(); v_key uuid; v_old uuid;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=v_actor) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_expires IS NULL OR p_expires<=now() OR p_expires>now()+interval '365 days'
 OR p_products IS NULL OR cardinality(p_products)=0 OR array_position(p_products,NULL) IS NOT NULL THEN
 RAISE EXCEPTION 'Invalid credential parameters'; END IF;
 PERFORM 1 FROM public.enterprise_accounts WHERE id=p_account AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_products) AS x(code) WHERE NOT EXISTS(
 SELECT 1 FROM public.enterprise_api_entitlements e JOIN public.enterprise_api_products p ON p.code=e.product_code
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id
 WHERE e.account_id=p_account AND e.product_code=x.code AND e.enabled AND p.enabled
 AND e.valid_from<=now() AND e.valid_until>now() AND c.status='active'
 AND c.start_date <= (now() AT TIME ZONE 'UTC')::date AND c.end_date >= (now() AT TIME ZONE 'UTC')::date))
 THEN RAISE EXCEPTION 'Product not entitled'; END IF;
 IF p_rotate IS NOT NULL THEN
 UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE id=p_rotate AND account_id=p_account AND revoked_at IS NULL RETURNING id INTO v_old;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credential unavailable'; END IF;
 END IF;
 INSERT INTO public.enterprise_api_keys(account_id,key_digest,expires_at) VALUES(p_account,p_digest,p_expires) RETURNING id INTO v_key;
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code)
 SELECT v_key,p_account,code FROM (SELECT DISTINCT unnest(p_products) AS code) s;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(p_account,v_actor,CASE WHEN p_rotate IS NULL THEN 'key_issued' ELSE 'key_rotated' END);
 RETURN v_key;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_issue_key(uuid,text,timestamptz,text[],uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_issue_key(uuid,text,timestamptz,text[],uuid) TO authenticated;
COMMIT;
