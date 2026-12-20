-- Test-only representation of the native app policy schema and roles.
ALTER TABLE public.organization_members ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';
CREATE OR REPLACE FUNCTION public.get_organization_role(uuid,uuid) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT role FROM public.organization_members WHERE organization_id=$1 AND user_id=$2 LIMIT 1
$$;
CREATE FUNCTION public.get_workspace_role(uuid,uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
ALTER TABLE public.decision_policy_evaluations ALTER COLUMN id SET DEFAULT gen_random_uuid(), ALTER COLUMN created_at SET DEFAULT now(), ADD COLUMN result jsonb, ADD COLUMN evaluated_by uuid;
CREATE TABLE public.decision_governance_policy_versions(policy_id uuid,version_number integer,snapshot jsonb,PRIMARY KEY(policy_id,version_number));
CREATE TABLE public.decision_policy_cycle_bindings(workspace_id uuid,approval_cycle integer,policy_id uuid,policy_version_number integer);
