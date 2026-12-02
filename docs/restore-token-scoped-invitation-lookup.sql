CREATE OR REPLACE FUNCTION public.get_organization_invite_by_token(p_token uuid)
RETURNS TABLE(organization_id uuid, organization_name text, invited_email text, role text, expires_at timestamptz, accepted_at timestamptz, inviter_full_name text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
 SELECT oi.organization_id,o.name,oi.invited_email,oi.role,oi.expires_at,oi.accepted_at,p.full_name
 FROM public.organization_invites oi JOIN public.organizations o ON o.id=oi.organization_id LEFT JOIN public.profiles p ON p.id=oi.invited_by
 WHERE oi.token=p_token AND oi.expires_at>now() AND oi.accepted_at IS NULL AND oi.delivery_status IS DISTINCT FROM 'cancelled';
$$;
REVOKE ALL ON FUNCTION public.get_organization_invite_by_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_organization_invite_by_token(uuid) TO anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_organization_invite(uuid) FROM PUBLIC,anon;