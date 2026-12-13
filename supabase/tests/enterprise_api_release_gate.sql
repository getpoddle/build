-- Run ONLY against a disposable database after applying all migrations.
BEGIN;
DO $$
DECLARE t record; f record;
BEGIN
 FOR t IN SELECT c.oid,c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'enterprise_api_%' LOOP
 IF NOT t.relrowsecurity THEN RAISE EXCEPTION 'Missing RLS: %',t.relname; END IF;
 IF has_table_privilege('anon',t.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',t.oid,'SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'Unexpected client table grant: %',t.relname; END IF;
 END LOOP;
 FOR f IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'enterprise_api_%' LOOP
 IF has_function_privilege('anon',f.oid,'EXECUTE') THEN RAISE EXCEPTION 'Anonymous RPC grant: %',f.proname; END IF;
 END LOOP;
 IF has_function_privilege('authenticated','public.enterprise_api_begin_war_room(text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Client can reserve requests'; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_products WHERE code='war_room_synthesis' AND (enabled OR runtime_ready)) THEN RAISE EXCEPTION 'Standalone synthesis enabled'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_products WHERE code<>'war_room_synthesis')<>19 THEN RAISE EXCEPTION 'Unexpected catalogue'; END IF;
END $$;
ROLLBACK;
