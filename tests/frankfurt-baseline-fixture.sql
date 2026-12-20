-- Disposable PostgreSQL only. No Supabase customer data, no backend credentials.
DO $$ BEGIN
 IF current_database() <> 'frankfurt_baseline_test' THEN
   RAISE EXCEPTION 'Refusing fixture outside disposable baseline database';
 END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
-- Only isolated roles; do not model production BYPASSRLS or grants.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
