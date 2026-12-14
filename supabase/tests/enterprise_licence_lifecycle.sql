-- Run only against an isolated database with a dedicated active test licence.
-- psql -v licence_id=<fixture UUID> -v admin_id=<fixture admin UUID> -f this_file
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('test.licence_id', :'licence_id', true);
SELECT set_config('request.jwt.claim.sub', :'admin_id', true);
DO $test$
DECLARE l public.enterprise_licences%ROWTYPE; v text; e jsonb; k text := 'lifecycle-replay-'||gen_random_uuid()::text;
BEGIN
 SELECT * INTO STRICT l FROM public.enterprise_licences WHERE id=current_setting('test.licence_id')::uuid;
 IF l.status <> 'active' OR l.licence_type NOT IN ('full','demonstration','paid_pilot') OR l.access_end IS NULL OR l.access_end <= current_date THEN RAISE EXCEPTION 'Invalid active fixture'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Missing fixture administrator'; END IF;
 IF (SELECT count(*) FROM public.enterprise_licences WHERE organization_id=l.organization_id)<>1 THEN RAISE EXCEPTION 'Fixture must have exactly one licence'; END IF;
 e:=public._enterprise_entitlement_core(l.organization_id);
 IF e->>'status' IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Active entitlement missing'; END IF;
 e:=public.enterprise_reserve_ai_session(l.organization_id,NULL,auth.uid(),'war_room',k);
 IF e->>'allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Active fixture reservation failed'; END IF;
 v:=public.enterprise_licence_action(l.id,'suspend');
 IF v IS DISTINCT FROM 'suspended' THEN RAISE EXCEPTION 'Suspension failed'; END IF;
 IF public.enterprise_has_capability(l.organization_id,'war_room') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Suspended capability bypass'; END IF;
 e:=public.enterprise_reserve_ai_session(l.organization_id,NULL,auth.uid(),'war_room','lifecycle-test-'||gen_random_uuid()::text);
 IF e->>'allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Suspended reservation bypass'; END IF;
 e:=public.enterprise_reserve_ai_session(l.organization_id,NULL,auth.uid(),'war_room',k);
 IF e->>'allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Suspended replay bypass'; END IF;
 v:=public.enterprise_licence_action(l.id,'reactivate');
 IF v IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Reactivation failed'; END IF;
 e:=public._enterprise_entitlement_core(l.organization_id);
 IF e->>'status' IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Entitlement not restored'; END IF;
 e:=public.enterprise_reserve_ai_session(l.organization_id,NULL,auth.uid(),'war_room',k);
 IF e->>'allowed' IS DISTINCT FROM 'true' OR e->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Reinstated replay failed'; END IF;
 e:=public.enterprise_reserve_ai_session(l.organization_id,NULL,auth.uid(),'different_operation',k);
 IF e->>'allowed' IS DISTINCT FROM 'false' OR e->>'reason' IS DISTINCT FROM 'idempotency_conflict' THEN RAISE EXCEPTION 'Mismatched replay accepted'; END IF;
 PERFORM public.enterprise_licence_action(l.id,'suspend');
 UPDATE public.enterprise_licences SET access_end=current_date-1 WHERE id=l.id;
 BEGIN
   PERFORM public.enterprise_licence_action(l.id,'reactivate');
   RAISE EXCEPTION 'TEST: expired reactivation unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'Expired licence must be renewed' THEN RAISE; END IF;
 END;
 v:=public.enterprise_licence_action(l.id,'renew',1);
 IF v IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Renewal failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_licences WHERE id=l.id AND access_end>current_date AND status='active') THEN RAISE EXCEPTION 'Renewal did not restore dates'; END IF;
END $test$;
ROLLBACK;
