-- Review candidate only; do not deploy before entitlement integration.
CREATE OR REPLACE FUNCTION public.accept_platform_invitation(p_token_hash text,p_company_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_uid uuid := auth.uid();
 v_email text;
 v_inv public.platform_invitations%ROWTYPE;
 v_org uuid;
BEGIN
 IF v_uid IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
 SELECT lower(btrim(email)) INTO v_email FROM auth.users WHERE id=v_uid AND email_confirmed_at IS NOT NULL;
 IF v_email IS NULL THEN RAISE EXCEPTION 'Verified email required'; END IF;
 SELECT * INTO v_inv FROM public.platform_invitations WHERE token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND OR v_inv.invited_email IS DISTINCT FROM v_email THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
 IF v_inv.accepted_at IS NOT NULL THEN
  IF v_inv.accepted_by=v_uid THEN RETURN jsonb_build_object('organization_id',v_inv.organization_id,'replayed',true); END IF;
  RAISE EXCEPTION 'Invalid invitation';
 END IF;
 IF v_inv.revoked_at IS NOT NULL OR v_inv.expires_at<=now() OR v_inv.delivery_status<>'submitted' THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
 IF p_company_name IS NULL OR length(btrim(p_company_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Invalid company name'; END IF;
 -- Fail closed until the entitlement provisioning function is implemented and reviewed.
 RAISE EXCEPTION 'Platform invitation provisioning is not enabled';
END;
$$;
REVOKE ALL ON FUNCTION public.accept_platform_invitation(text,text) FROM PUBLIC, anon, authenticated;
-- Grant authenticated execution only after provisioning is complete.
