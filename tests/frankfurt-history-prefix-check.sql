DO $$
BEGIN
 IF to_regclass('public.profiles') IS NULL OR to_regclass('public.notifications') IS NULL
 OR to_regclass('public.messages') IS NULL OR to_regclass('public.pods') IS NULL
 THEN RAISE EXCEPTION 'Historical prefix did not build prerequisite tables'; END IF;
 IF (SELECT count(*) FROM public.pods) <> 8 THEN RAISE EXCEPTION 'Historical seed mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('profiles','notifications','messages','pods') AND NOT c.relrowsecurity)
 THEN RAISE EXCEPTION 'Expected historical RLS missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='avatars')
 THEN RAISE EXCEPTION 'Historical storage bucket missing'; END IF;
END $$;
