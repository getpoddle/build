-- Test-only extension of the isolated prerequisite schema. Not a production migration.
ALTER TABLE public.workspaces ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ADD COLUMN name text, ADD COLUMN description text, ADD COLUMN source text NOT NULL DEFAULT 'app',
 ADD COLUMN owner_id uuid NOT NULL DEFAULT gen_random_uuid(), ADD COLUMN workspace_type text,
 ADD COLUMN is_public boolean NOT NULL DEFAULT false, ADD COLUMN plan text, ADD COLUMN subscription_status text,
 ADD COLUMN decision_origin text, ADD COLUMN decision_source_system text, ADD COLUMN decision_external_reference text,
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD CONSTRAINT workspaces_source_check CHECK(source IN ('app','slack'));
ALTER TABLE public.workspaces ALTER COLUMN decision_status SET DEFAULT 'exploring';
ALTER TABLE public.decision_events ADD COLUMN actor_id text, ADD COLUMN payload jsonb;
CREATE TABLE public.workspace_creation_log(workspace_id uuid,owner_id uuid NOT NULL,workspace_name text,created_at timestamptz);
CREATE TABLE public.organization_members(organization_id uuid,user_id uuid);
CREATE FUNCTION public.get_organization_role(uuid,uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
-- Stub the app capacity policy, not the API quota checks; production policy must be tested separately.
CREATE FUNCTION public.enterprise_check_workspace_slot(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"allowed":true}'::jsonb $$;
GRANT SELECT,INSERT,UPDATE ON public.workspaces,public.decision_events,public.decision_lifecycles,public.workspace_creation_log TO service_role;
GRANT SELECT ON public.organization_members TO service_role;

-- Match the existing Frankfurt service-role grants verified read-only. The
-- PostgreSQL CI bootstrap does not install Supabase's default privileges.
GRANT SELECT,UPDATE ON public.enterprise_accounts TO service_role;
GRANT SELECT ON public.enterprise_contracts TO service_role;

ALTER TABLE public.decision_claims ADD COLUMN agent_role text, ADD COLUMN agent_name text, ADD COLUMN evidence_refs jsonb, ADD COLUMN confidence numeric, ADD COLUMN validity_period_days integer, ADD COLUMN supporting_notes text;
ALTER TABLE public.decision_governance_policies ADD COLUMN designated_authorities uuid[] NOT NULL DEFAULT '{}';
CREATE TABLE public.domain_owners(workspace_id uuid,category_key text,owner_user_id uuid);
CREATE TABLE public.decision_outcome_plans(workspace_id uuid);
GRANT INSERT ON public.decision_claims TO service_role;
GRANT SELECT ON public.domain_owners,public.decision_outcome_plans TO service_role;
