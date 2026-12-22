-- Isolated synthetic PostgreSQL only. Not a current production parity claim.
DO $$
DECLARE name text;
BEGIN
 IF current_database() <> 'historical_prefix' THEN RAISE EXCEPTION 'Unexpected database'; END IF;
 FOREACH name IN ARRAY ARRAY['profiles','pods','pod_assumptions','assumption_forecasts','assumption_risks','assumption_scenarios'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||name) AND relrowsecurity)
  THEN RAISE EXCEPTION 'Historical table/RLS missing: %',name; END IF;
 END LOOP;
 IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name IN ('first_name','last_name'))<>2
 THEN RAISE EXCEPTION '64th migration did not install profile fields'; END IF;
 FOREACH name IN ARRAY ARRAY['assumption_forecasts','assumption_risks','assumption_scenarios'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.'||name) AND contype='f' AND confrelid='public.profiles'::regclass)
  THEN RAISE EXCEPTION 'Historical profile foreign key missing: %',name; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='verified')
 OR to_regprocedure('public.check_verification_eligibility(uuid)') IS NULL
 OR to_regprocedure('public.notify_new_follower()') IS NULL THEN RAISE EXCEPTION 'March verification/notification checkpoint missing'; END IF;
END $$;
