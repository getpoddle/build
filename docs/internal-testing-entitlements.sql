-- Review only. Explicit organization-scoped internal testing authorization.
CREATE TABLE public.internal_testing_entitlements (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 granted_by uuid NOT NULL REFERENCES public.admins(id),
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 PRIMARY KEY(user_id,organization_id)
);
ALTER TABLE public.internal_testing_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.internal_testing_entitlements FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.internal_testing_entitlements TO service_role;
CREATE FUNCTION public.has_internal_testing_entitlement(p_user_id uuid,p_organization_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (
 SELECT 1 FROM public.internal_testing_entitlements e
 JOIN public.admins a ON a.id=e.user_id
 JOIN public.organization_members m ON m.user_id=e.user_id AND m.organization_id=e.organization_id
 JOIN public.organizations o ON o.id=e.organization_id AND o.owner_id=e.user_id
 WHERE e.user_id=p_user_id AND e.organization_id=p_organization_id AND e.revoked_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_accounts x WHERE x.organization_id=e.organization_id)
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_licences x WHERE x.organization_id=e.organization_id)
 );
$$;
REVOKE ALL ON FUNCTION public.has_internal_testing_entitlement(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.has_internal_testing_entitlement(uuid,uuid) TO service_role;
-- No grants seeded automatically. Explicitly identify approved internal organizations before provisioning.
