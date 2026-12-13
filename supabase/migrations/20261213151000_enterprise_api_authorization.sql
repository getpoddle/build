BEGIN;
-- Only trusted server code may call this resolver. Input is a SHA-256 digest
-- of a high-entropy credential, never the raw credential.
CREATE FUNCTION public.enterprise_api_authorize(p_digest text, p_product text)
RETURNS TABLE(account_id uuid, key_id uuid, monthly_limit bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
 SELECT k.account_id,k.id,e.monthly_limit
 FROM public.enterprise_api_keys k
 JOIN public.enterprise_api_key_scopes s ON s.key_id=k.id AND s.account_id=k.account_id
 JOIN public.enterprise_api_entitlements e ON e.account_id=s.account_id AND e.product_code=s.product_code
 JOIN public.enterprise_api_products p ON p.code=e.product_code
 JOIN public.enterprise_accounts a ON a.id=k.account_id
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id
 WHERE k.key_digest=p_digest AND s.product_code=p_product
 AND k.revoked_at IS NULL AND k.expires_at>now()
 AND e.enabled AND p.enabled AND e.valid_from<=now() AND e.valid_until>now()
 AND a.status='active' AND c.status='active'
 AND c.start_date IS NOT NULL AND c.start_date <= (now() AT TIME ZONE 'UTC')::date
 AND c.end_date IS NOT NULL AND c.end_date >= (now() AT TIME ZONE 'UTC')::date;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_authorize(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_authorize(text,text) TO service_role;
-- Revocation is restricted to the trusted server; record actor from verified
-- admin identity, not from an untrusted request body.
CREATE FUNCTION public.enterprise_api_revoke_key(p_key uuid,p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v_account uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.admins WHERE id=p_actor) THEN
 RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501';
 END IF;
 UPDATE public.enterprise_api_keys SET revoked_at=now()
 WHERE id=p_key AND revoked_at IS NULL RETURNING account_id INTO v_account;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action)
 VALUES(v_account,p_actor,'key_revoked');
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_revoke_key(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_revoke_key(uuid,uuid) TO service_role;
COMMIT;
