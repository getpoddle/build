CREATE OR REPLACE FUNCTION public.revoke_customer_invitation(p_invitation_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'Forbidden'; END IF;
 UPDATE public.organization_invites SET expires_at = least(expires_at, now()), delivery_status = 'cancelled'
 WHERE id = p_invitation_id AND accepted_at IS NULL AND delivery_status <> 'cancelled';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_customer_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_customer_invitation(uuid) TO authenticated;