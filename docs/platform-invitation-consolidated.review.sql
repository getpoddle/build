-- Consolidated review candidate; activation remains disabled pending staging validation.
BEGIN;
-- Review candidate: platform invitations, independent of organization membership.
CREATE TABLE public.platform_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 invited_email text NOT NULL CHECK (invited_email = lower(btrim(invited_email)) AND length(invited_email) BETWEEN 3 AND 254),
 token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
 invited_by uuid NOT NULL REFERENCES auth.users(id),
 access_type text NOT NULL CHECK (access_type IN ('complimentary','demonstration')),
 enable_war_room boolean NOT NULL,
 licence_days integer NOT NULL CHECK (licence_days BETWEEN 1 AND 365),
 authorized_users integer NOT NULL CHECK (authorized_users BETWEEN 1 AND 10000),
 max_workspaces integer NOT NULL CHECK (max_workspaces BETWEEN 1 AND 10000),
 max_departments integer NOT NULL CHECK (max_departments BETWEEN 1 AND 10000),
 ai_session_limit integer NOT NULL CHECK (ai_session_limit BETWEEN 1 AND 1000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
 revoked_at timestamptz,
 accepted_at timestamptz,
 accepted_by uuid REFERENCES auth.users(id),
 organization_id uuid REFERENCES public.organizations(id),
 delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','submitted','failed')),
 CHECK (expires_at > created_at),
 CHECK ((accepted_at IS NULL AND accepted_by IS NULL AND organization_id IS NULL) OR (accepted_at IS NOT NULL AND accepted_by IS NOT NULL AND organization_id IS NOT NULL)),
 CHECK (revoked_at IS NULL OR accepted_at IS NULL)
);
ALTER TABLE public.platform_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.platform_invitations TO service_role;
CREATE INDEX platform_invitations_email_idx ON public.platform_invitations(invited_email, expires_at) WHERE accepted_at IS NULL AND revoked_at IS NULL;
-- Do not enable signup until atomic acceptance, entitlement provisioning and email delivery are implemented.

-- Review candidate; deploy with platform invitation schema.
CREATE OR REPLACE FUNCTION public.create_platform_invitation(p_email text,p_token_hash text,p_access_type text,p_admin_id uuid,p_days integer,p_users integer,p_workspaces integer,p_departments integer,p_sessions integer,p_war_room boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admins WHERE id=p_admin_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('platform-inviter:'||p_admin_id::text));
 IF (SELECT count(*) FROM public.platform_invitations WHERE invited_by=p_admin_id AND created_at>now()-interval '24 hours')>=50 THEN RAISE EXCEPTION 'Invitation limit reached'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('platform-recipient:'||p_email));
 IF EXISTS(SELECT 1 FROM public.platform_invitations WHERE invited_email=p_email AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()) THEN RAISE EXCEPTION 'Live invitation already exists'; END IF;
 INSERT INTO public.platform_invitations(invited_email,token_hash,access_type,invited_by,licence_days,authorized_users,max_workspaces,max_departments,ai_session_limit,enable_war_room) VALUES(p_email,p_token_hash,p_access_type,p_admin_id,p_days,p_users,p_workspaces,p_departments,p_sessions,p_war_room) RETURNING id INTO v_id;
 RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_platform_invitation(text,text,text,uuid,integer,integer,integer,integer,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_platform_invitation(text,text,text,uuid,integer,integer,integer,integer,integer,boolean) TO service_role;

-- Rotate the existing invitation atomically; preserve its original allocation.
CREATE OR REPLACE FUNCTION public.rotate_platform_invitation(p_id uuid,p_token_hash text,p_admin_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_email text; v_inv public.platform_invitations%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admins WHERE id=p_admin_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT invited_email INTO v_email FROM public.platform_invitations WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('platform-recipient:'||v_email));
 SELECT * INTO v_inv FROM public.platform_invitations WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR v_inv.accepted_at IS NOT NULL OR v_inv.revoked_at IS NOT NULL OR v_inv.expires_at<=now() THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
 UPDATE public.platform_invitations SET token_hash=p_token_hash,delivery_status='pending' WHERE id=p_id;
 RETURN v_email;
END;
$$;
REVOKE ALL ON FUNCTION public.rotate_platform_invitation(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rotate_platform_invitation(uuid,text,uuid) TO service_role;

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

COMMIT;
