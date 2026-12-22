-- Disposable PostgreSQL fixture; never run on a hosted database.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE TABLE public.enterprise_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),legal_company_name text NOT NULL,primary_contact_email text,technical_contact_email text,status text NOT NULL,organization_id uuid);
CREATE TABLE public.enterprise_api_products (code text PRIMARY KEY,display_name text,enabled boolean,runtime_ready boolean);
CREATE TABLE public.enterprise_contracts (id uuid PRIMARY KEY,account_id uuid,status text,start_date date,end_date date);
CREATE TABLE public.enterprise_licences (account_id uuid,organization_id uuid,contract_id uuid,status text,access_start date,access_end date);
CREATE TABLE public.enterprise_api_entitlements (account_id uuid,contract_id uuid,product_code text,enabled boolean,valid_from timestamptz,valid_until timestamptz,monthly_limit bigint);
CREATE TABLE public.enterprise_api_usage (account_id uuid,product_code text,period_start date,consumed bigint);
CREATE TABLE public.enterprise_api_keys(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid,key_digest text UNIQUE,created_at timestamptz DEFAULT now(),expires_at timestamptz,revoked_at timestamptz);
CREATE TABLE public.enterprise_api_key_scopes(key_id uuid,account_id uuid,product_code text);
CREATE TABLE public.enterprise_api_audit_logs(account_id uuid,actor_id uuid,action text);
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
