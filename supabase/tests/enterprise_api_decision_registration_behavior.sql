-- Run ONLY against a disposable, production-shaped database after both
-- lifecycle migrations. Never run this script against Frankfurt production.
-- Provision two distinct synthetic active organizations with active contracts,
-- licences, available workspace slots and Decision Ledger credentials, and
-- no organization_members for the first organization. Supply their synthetic
-- key digests (not bearer keys) as psql variables:
-- psql -v ON_ERROR_STOP=1 -v api_only_test=true -v digest_a=... -v digest_b=... -f ...
\if :{?api_only_test}
\else
\quit
\endif
\if :api_only_test
\else
\quit
\endif
BEGIN;
SELECT set_config('test.api_only_digest_a', :'digest_a', true);
SELECT set_config('test.api_only_digest_b', :'digest_b', true);
SET LOCAL ROLE service_role;
DO $$
DECLARE
 da text:=current_setting('test.api_only_digest_a');
 db text:=current_setting('test.api_only_digest_b');
 aa uuid; ab uuid; ka uuid; oa uuid; ob uuid;
 rid uuid:=gen_random_uuid(); did uuid; r jsonb; usage_before bigint; usage_after bigint;
 inp jsonb:='{"title":"Synthetic decision","description":"No application user","source_system":"integration-test","external_reference":"fixture-1"}'::jsonb;
BEGIN
 IF has_function_privilege('anon','public.enterprise_api_register_decision(text,uuid,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.enterprise_api_register_decision(text,uuid,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.enterprise_api_get_decision(text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected app-role permission'; END IF;
 SELECT a.account_id,a.key_id,e.organization_id INTO STRICT aa,ka,oa FROM public.enterprise_api_authorize(da,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id;
 SELECT a.account_id,e.organization_id INTO STRICT ab,ob FROM public.enterprise_api_authorize(db,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id;
 IF aa=ab OR oa=ob OR oa IS NULL OR ob IS NULL THEN RAISE EXCEPTION 'Two distinct fixtures required'; END IF;
 IF EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=oa) THEN RAISE EXCEPTION 'API-only fixture must not have application members'; END IF;
 SELECT coalesce(sum(consumed),0) INTO usage_before FROM public.enterprise_api_usage WHERE account_id=aa AND product_code='decision_ledger';
 r:=public.enterprise_api_register_decision(da,rid,inp||jsonb_build_object('owner_id',gen_random_uuid()));
 IF r->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Caller-controlled owner accepted'; END IF;
 r:=public.enterprise_api_register_decision(da,rid,inp);
 IF r->>'status' IS DISTINCT FROM 'created' OR r->>'authorization_status' IS DISTINCT FROM 'not_evaluated' THEN RAISE EXCEPTION 'API-only creation failed: %',r->>'status'; END IF;
 did:=(r->>'decision_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.workspaces WHERE id=did AND organization_id=oa AND api_origin_account_id=aa AND owner_id IS NULL AND source='api' AND NOT is_public) THEN RAISE EXCEPTION 'Incorrect decision ownership'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN RAISE EXCEPTION 'Missing draft lifecycle'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_events WHERE workspace_id=did AND event_type='decision_created' AND actor_type='system' AND payload->>'account_id'=aa::text AND payload->>'credential_id'=ka::text) THEN RAISE EXCEPTION 'Missing API audit attribution'; END IF;
 IF EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=oa) THEN RAISE EXCEPTION 'App membership created unexpectedly'; END IF;
 r:=public.enterprise_api_register_decision(da,rid,inp);
 IF r->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate registration accepted'; END IF;
 SELECT coalesce(sum(consumed),0) INTO usage_after FROM public.enterprise_api_usage WHERE account_id=aa AND product_code='decision_ledger';
 IF usage_after<>usage_before+1 THEN RAISE EXCEPTION 'Incorrect registration usage'; END IF;
 r:=public.enterprise_api_get_decision(da,did);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'owner_kind' IS DISTINCT FROM 'organization' THEN RAISE EXCEPTION 'API-only read failed'; END IF;
 r:=public.enterprise_api_get_decision(db,did);
 IF r IS NOT NULL THEN RAISE EXCEPTION 'Cross-tenant disclosure or unexpected fixture quota status'; END IF;
 UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE id=ka;
 r:=public.enterprise_api_register_decision(da,gen_random_uuid(),inp);
 IF r->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'Revoked key accepted'; END IF;
 IF public.enterprise_api_get_decision(da,did) IS NOT NULL THEN RAISE EXCEPTION 'Revoked key read accepted'; END IF;
 RAISE NOTICE 'API-only registration behavioral assertions passed';
END $$;
ROLLBACK;
