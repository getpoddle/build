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
