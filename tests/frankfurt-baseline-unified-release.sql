-- Disposable catalog compatibility test only. Never run on hosted Frankfurt.
-- No data, privilege restoration, external calls or production migration markers.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'frankfurt_baseline_test' THEN
   RAISE EXCEPTION 'Refusing unified release rehearsal outside disposable database';
 END IF;
 IF (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 159 THEN
   RAISE EXCEPTION 'Expected captured Frankfurt relational baseline';
 END IF;
 IF to_regprocedure('public.enterprise_api_register_decision(text,uuid,jsonb)') IS NOT NULL THEN
   RAISE EXCEPTION 'Expected pre-release Frankfurt routines';
 END IF;
END $$;

-- Rehearse exact checked-in SQL, without synthetic compatibility alterations.
\ir ../supabase/migrations/20261218121947_enterprise_linked_war_room.sql
\ir ../supabase/migrations/20261218122500_enterprise_api_decision_registration.sql
\ir ../docs/enterprise-linked-quick-analysis.review.sql
\ir ../docs/enterprise-automatic-unified-response.review.sql

DO $$
DECLARE signature text; f regprocedure; c text;
BEGIN
 FOREACH signature IN ARRAY ARRAY[
 'enterprise_api_register_decision(text,uuid,jsonb)',
 'enterprise_api_start_decision_analysis(text,uuid,jsonb)',
 'enterprise_api_start_governed_analysis(text,uuid,jsonb,jsonb)',
 'enterprise_api_start_quick_decision(text,uuid,jsonb)',
 'enterprise_api_read_automatic_decision(text,uuid,uuid,text[],integer,integer,boolean,boolean,boolean)',
 'enterprise_api_read_decision_bundle(text,uuid,text[],integer,integer,boolean)',
 'enterprise_api_read_request_bundle(text,uuid,text[],integer,integer,boolean)',
 'enterprise_api_read_decision_analysis(text,uuid)',
 'enterprise_api_read_quick_decision(text,uuid)',
 'enterprise_api_read_access(text)'
 ] LOOP
   f:=to_regprocedure('public.'||signature);
   IF f IS NULL THEN RAISE EXCEPTION 'Missing release RPC %',signature; END IF;
   IF NOT has_function_privilege('service_role',f,'EXECUTE')
      OR has_function_privilege('anon',f,'EXECUTE')
      OR has_function_privilege('authenticated',f,'EXECUTE')
      OR EXISTS(SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f AND a.grantee=0 AND a.privilege_type='EXECUTE')
   THEN RAISE EXCEPTION 'Unexpected release RPC privileges: %',signature; END IF;
 END LOOP;
 FOREACH c IN ARRAY ARRAY['api_origin_account_id','api_registration_request_id'] LOOP
   IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='workspaces' AND column_name=c) THEN
      RAISE EXCEPTION 'Missing registration provenance %',c;
   END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('workspaces','workspace_creation_log') AND column_name='owner_id' AND is_nullable <> 'YES') THEN
   RAISE EXCEPTION 'API registration cannot be organization-owned';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.workspaces'::regclass AND conname='workspaces_api_principal_check' AND convalidated)
    OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.enterprise_api_war_room_sessions'::regclass AND tgname='enterprise_api_linked_war_room_completed' AND tgenabled <> 'D') THEN
   RAISE EXCEPTION 'Missing principal constraint or completion trigger';
 END IF;
 FOREACH c IN ARRAY ARRAY['enterprise_api_agent_grants','enterprise_api_action_requests','enterprise_api_quick_analysis_jobs'] LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||c) AND relrowsecurity) THEN
     RAISE EXCEPTION 'Missing release table or RLS: %',c;
   END IF;
   IF has_table_privilege('anon','public.'||c,'SELECT,INSERT,UPDATE,DELETE')
      OR has_table_privilege('authenticated','public.'||c,'SELECT,INSERT,UPDATE,DELETE') THEN
     RAISE EXCEPTION 'Client table access: %',c;
   END IF;
 END LOOP;
END $$;

-- Invalid service requests must fail closed even without restored grants/data.
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF public.enterprise_api_register_decision(NULL,NULL,'{}'::jsonb)->>'status' IS DISTINCT FROM 'unauthorized' THEN
   RAISE EXCEPTION 'Registration did not reject missing request identifier';
 END IF;
 IF public.enterprise_api_read_automatic_decision(NULL,NULL,NULL,ARRAY[]::text[],0,10,false,false,false)->>'status' IS DISTINCT FROM 'invalid_input' THEN
   RAISE EXCEPTION 'Unified reader accepted missing decision/request identifier';
 END IF;
END $$;
RESET ROLE;
\ir frankfurt-baseline-commercial-behavior.sql
\ir frankfurt-baseline-billing-behavior.sql
ROLLBACK;
