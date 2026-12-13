-- Minimal isolated prerequisite schema, never deploy this file.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.admins(id uuid PRIMARY KEY);
CREATE TABLE public.enterprise_accounts(id uuid PRIMARY KEY,legal_company_name text,status text);
CREATE TABLE public.enterprise_contracts(id uuid PRIMARY KEY,account_id uuid REFERENCES public.enterprise_accounts(id),status text,start_date date,end_date date);
