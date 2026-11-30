/*
# Admin organization listing RPC

1. Plain-English summary
   Platform administrators need the full organization list when mapping an
   enterprise account to the customer's product organization. The
   `organizations` table is intentionally member-scoped (admins are not
   necessarily members of customer organizations), so this SECURITY DEFINER
   function lets explicit platform admins read id/name/slug of every
   organization. Membership visibility rules for ordinary users are unchanged.

2. Security changes
   - New function `list_organizations_admin`, SECURITY DEFINER, search_path
     pinned, re-verifying `admins` membership server-side on every call.
   - EXECUTE revoked from PUBLIC and anon; granted to authenticated (the
     function itself rejects non-admins).
   - No table-level grants are changed; organizations RLS is untouched.
*/

CREATE OR REPLACE FUNCTION public.list_organizations_admin()
RETURNS TABLE(id uuid, name text, slug text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT o.id, o.name, o.slug
  FROM organizations o
  WHERE EXISTS (SELECT 1 FROM admins WHERE admins.id = auth.uid())
  ORDER BY o.name;
$function$;

REVOKE EXECUTE ON FUNCTION public.list_organizations_admin FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_organizations_admin TO authenticated;
