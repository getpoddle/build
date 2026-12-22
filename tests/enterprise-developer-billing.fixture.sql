-- Extends the disposable console fixture; never run on production.
CREATE TABLE public.organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,slug text UNIQUE NOT NULL,owner_id uuid NOT NULL);
CREATE TABLE public.organization_members(organization_id uuid REFERENCES public.organizations(id),user_id uuid NOT NULL);
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY human_org_access ON public.organizations FOR ALL TO authenticated USING(true) WITH CHECK(true);
GRANT ALL ON public.organizations,public.organization_members TO service_role,authenticated;
ALTER TABLE public.enterprise_accounts ADD COLUMN stripe_customer_id text;
ALTER TABLE public.enterprise_contracts ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.enterprise_contracts ADD COLUMN contract_value numeric, ADD COLUMN currency text, ADD COLUMN billing_frequency text, ADD COLUMN payment_terms_days integer, ADD COLUMN notes text;
ALTER TABLE public.enterprise_licences ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ADD COLUMN licence_type text,ADD COLUMN authorized_users integer,ADD COLUMN max_workspaces integer,ADD COLUMN max_departments integer,ADD COLUMN ai_session_limit integer,ADD COLUMN governance_capabilities jsonb,ADD COLUMN activated_at timestamptz,ADD COLUMN suspended_at timestamptz,ADD COLUMN notes text;

-- Match the Frankfurt entitlement rate-limit column.
ALTER TABLE public.enterprise_api_entitlements ADD COLUMN requests_per_minute integer NOT NULL DEFAULT 30;
