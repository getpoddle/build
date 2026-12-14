-- Review candidate only; do not deploy before entitlement integration.
CREATE OR REPLACE FUNCTION public.accept_platform_invitation(p_token_hash text,p_company_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_uid uuid := auth.uid();
 v_email text;
 v_inv public.platform_invitations%ROWTYPE;
 v_org uuid;
 v_account uuid;
 v_licence uuid;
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
 -- Provision all records atomically; activation remains separately controlled.
 IF NOT EXISTS (SELECT 1 FROM public.admins WHERE id=v_inv.invited_by) THEN RAISE EXCEPTION 'Invitation authorization withdrawn'; END IF;
 SELECT id INTO STRICT v_org FROM public.create_organization(btrim(p_company_name));
 INSERT INTO public.enterprise_accounts(legal_company_name,primary_contact_email,organization_id,account_owner,status)
 VALUES(btrim(p_company_name),v_email,v_org,v_inv.invited_by,'active') RETURNING id INTO v_account;
 -- Activate only the explicitly authorized finite allocation. Explicit capability mapping prevents default allow.
 INSERT INTO public.enterprise_licences(account_id,organization_id,licence_type,status,authorized_users,max_workspaces,max_departments,ai_session_limit,governance_capabilities,notes,access_start,access_end,activated_at)
 VALUES(v_account,v_org,'demonstration','active',v_inv.authorized_users,v_inv.max_workspaces,v_inv.max_departments,v_inv.ai_session_limit,jsonb_build_object('enabled_capabilities',CASE WHEN v_inv.enable_war_room THEN jsonb_build_array('war_room','war_room_synthesis') ELSE '[]'::jsonb END),'Platform invitation: '||v_inv.access_type,current_date,current_date+v_inv.licence_days-1,now()) RETURNING id INTO v_licence;
 INSERT INTO public.enterprise_commercial_audit(entity_type,entity_id,account_id,admin_id,action,details)
 VALUES('licence',v_licence,v_account,v_inv.invited_by,'platform_invitation_provisioned',jsonb_build_object('invitation_id',v_inv.id,'access_type',v_inv.access_type));
 UPDATE public.platform_invitations SET accepted_at=now(),accepted_by=v_uid,organization_id=v_org WHERE id=v_inv.id;
 RETURN jsonb_build_object('organization_id',v_org,'licence_id',v_licence,'licence_status','active','replayed',false);
END;
$$;
REVOKE ALL ON FUNCTION public.accept_platform_invitation(text,text) FROM PUBLIC, anon, authenticated;
-- Grant authenticated execution only after provisioning is complete.
