-- Isolated review candidate. Apply only after the agent governance migration and Frankfurt validation.
-- Privileged lookup is limited to the caller's current org owner/admin membership.
-- No raw key, digest, key ID, action payload, cross-account permission or new issuance authority.
CREATE FUNCTION public.enterprise_api_organization_agent_grants(p_organization uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.organization_members m WHERE m.organization_id=p_organization AND m.user_id=auth.uid() AND m.role IN ('owner','admin')
 ) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN COALESCE((
  SELECT jsonb_agg(to_jsonb(g) ORDER BY g.created_at DESC,g.agent_id DESC) FROM (
   SELECT g.id AS agent_id,g.agent_name,g.action_code,g.category,g.max_amount_minor,g.currency,g.authority_reference,g.created_at,k.expires_at,k.revoked_at
   FROM public.enterprise_api_agent_grants g
   JOIN public.enterprise_accounts a ON a.id=g.account_id
   JOIN public.enterprise_api_keys k ON k.id=g.key_id AND k.account_id=a.id
   WHERE a.organization_id=p_organization
   ORDER BY g.created_at DESC,g.id DESC LIMIT 500
  ) g
 ),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_organization_agent_grants(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_organization_agent_grants(uuid) TO authenticated;

-- Revocation only; unlike the platform admin RPC this cannot target an arbitrary key.
-- Allow revocation even after licence suspension to preserve emergency controls.
CREATE FUNCTION public.enterprise_api_organization_revoke_agent(p_organization uuid,p_agent uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_account uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.organization_members m WHERE m.organization_id=p_organization AND m.user_id=auth.uid() AND m.role IN ('owner','admin')
 ) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 UPDATE public.enterprise_api_keys k SET revoked_at=now()
 FROM public.enterprise_api_agent_grants g JOIN public.enterprise_accounts a ON a.id=g.account_id
 WHERE g.id=p_agent AND a.organization_id=p_organization AND k.id=g.key_id AND k.account_id=a.id AND k.revoked_at IS NULL
 AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=p_organization AND m.user_id=auth.uid() AND m.role IN ('owner','admin'))
 RETURNING k.account_id INTO v_account;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(v_account,auth.uid(),'key_revoked');
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_organization_revoke_agent(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_organization_revoke_agent(uuid,uuid) TO authenticated;
