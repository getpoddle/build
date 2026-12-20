BEGIN;
\ir enterprise_api_execution_permit_fixture.sql
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; p jsonb; s jsonb; aid uuid; permit uuid; b text; request uuid:=gen_random_uuid(); issue_req uuid:=gen_random_uuid(); consume_req uuid:=gen_random_uuid(); act jsonb;
BEGIN
 -- No source observation or recommendations means no permit.
 r:=public.test_runtime_prepare(gen_random_uuid(),false);
 IF public.enterprise_api_issue_execution_permit(repeat('a',64),gen_random_uuid(),(r->>'authorization_id')::uuid,r->>'binding_digest',repeat('1',64))->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Incomplete review granted permit'; END IF;
 r:=public.test_runtime_prepare(request,true); aid:=(r->>'authorization_id')::uuid;b:=r->>'binding_digest';act:=r->'action';
 s:=public.enterprise_api_read_bound_action_with_permit(repeat('a',64),request);
 IF s->'execution_permit'->>'status' IS DISTINCT FROM 'ready_to_issue' OR s->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Review incorrectly authorizes execution: %',s; END IF;
 IF public.enterprise_api_issue_execution_permit(repeat('f',64),issue_req,aid,b,repeat('2',64)) IS NOT NULL OR public.enterprise_api_issue_execution_permit(repeat('b',64),issue_req,aid,b,repeat('2',64)) IS NOT NULL THEN RAISE EXCEPTION 'Nonagent can issue';END IF;
 IF public.enterprise_api_issue_execution_permit(repeat('a',64),issue_req,aid,repeat('9',64),repeat('2',64))->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Wrong binding issued';END IF;
 p:=public.enterprise_api_issue_execution_permit(repeat('a',64),issue_req,aid,b,repeat('2',64));permit:=(p->>'permit_id')::uuid;
 IF p->>'status' IS DISTINCT FROM 'issued' OR p->>'execution_allowed' IS DISTINCT FROM 'false' OR permit IS NULL OR p?'permit_digest' OR p?'permit_token' THEN RAISE EXCEPTION 'Issue failed: %',p;END IF;
 IF public.enterprise_api_issue_execution_permit(repeat('a',64),gen_random_uuid(),aid,b,repeat('3',64))->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Multiple permits for one authorization';END IF;
 IF public.enterprise_api_consume_execution_permit(repeat('a',64),consume_req,permit,repeat('2',64),b,act) IS NOT NULL
 OR public.enterprise_api_consume_execution_permit(repeat('b',64),consume_req,permit,repeat('2',64),b,act) IS NOT NULL
 OR public.enterprise_api_consume_execution_permit(repeat('f',64),consume_req,permit,repeat('9',64),b,act) IS NOT NULL THEN RAISE EXCEPTION 'Incorrect role/token consumption';END IF;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),consume_req,permit,repeat('2',64),b,act||'{"amount_minor":10001}')->>'status' IS DISTINCT FROM 'action_mismatch' THEN RAISE EXCEPTION 'Changed action permitted';END IF;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),consume_req,permit,repeat('2',64),repeat('9',64),act)->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Wrong digest consumed';END IF;
 p:=public.enterprise_api_consume_execution_permit(repeat('f',64),consume_req,permit,repeat('2',64),b,act);
 IF p->>'status' IS DISTINCT FROM 'consumed' OR p->>'execution_allowed' IS DISTINCT FROM 'true' OR p->>'execution_status' IS DISTINCT FROM 'not_observed' THEN RAISE EXCEPTION 'Exact permit not consumed: %',p; END IF;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),consume_req,permit,repeat('2',64),b,act)->>'status' IS DISTINCT FROM 'terminal'
 OR public.enterprise_api_revoke_execution_permit(repeat('a',64),gen_random_uuid(),permit)->>'status' IS DISTINCT FROM 'terminal' THEN RAISE EXCEPTION 'Terminal receipt replay/reversal'; END IF;
 s:=public.enterprise_api_read_bound_action_with_permit(repeat('a',64),request);
 IF s->'execution_permit'->>'status' IS DISTINCT FROM 'consumed' OR s->>'execution_allowed' IS DISTINCT FROM 'false' OR s->'execution_permit'->>'execution_allowed' IS DISTINCT FROM 'false' OR s->'execution_permit'?'permit_digest' THEN RAISE EXCEPTION 'Historical read repeated positive grant';END IF;
 IF (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id IN (issue_req,consume_req))<>2
 OR (SELECT count(*) FROM public.decision_events WHERE payload->>'permit_id'=permit::text AND payload->>'action' IN ('api_execution_permit_issued','api_execution_permit_consumed'))<>2 THEN RAISE EXCEPTION 'Usage or receipt audit mismatch'; END IF;
 -- Explicit revoke by original agent; verifier cannot revoke.
 r:=public.test_runtime_issue(gen_random_uuid(),repeat('3',64));permit:=(r->>'permit_id')::uuid;
 IF public.enterprise_api_revoke_execution_permit(repeat('b',64),gen_random_uuid(),permit) IS NOT NULL THEN RAISE EXCEPTION 'Foreign revoke';END IF;
 p:=public.enterprise_api_revoke_execution_permit(repeat('a',64),gen_random_uuid(),permit);
 IF p->>'status' IS DISTINCT FROM 'revoked' OR public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),permit,repeat('3',64),r->>'binding_digest',r->'action')->>'status' IS DISTINCT FROM 'terminal' THEN RAISE EXCEPTION 'Revoked permit consumed';END IF;
END $$;
-- Expiration uses wall clock; trusted DB owner adjusts only this fixture's
-- issuance/expiry timestamps to avoid a 30-second test delay.
SELECT public.test_runtime_issue('99100000-0000-4000-8000-000000000004',repeat('4',64));
RESET ROLE;
UPDATE public.enterprise_api_execution_permits SET created_at=clock_timestamp()-interval '31 seconds',expires_at=clock_timestamp()-interval '2 seconds' WHERE permit_digest=repeat('4',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; a jsonb;
BEGIN
 SELECT * INTO p FROM public.enterprise_api_execution_permits WHERE permit_digest=repeat('4',64);
 SELECT proposed_action INTO a FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),p.id,repeat('4',64),p.binding_digest,a)->>'status' IS DISTINCT FROM 'expired' THEN RAISE EXCEPTION 'Expired permit consumed';END IF;
END $$;
SELECT public.test_runtime_issue('99100000-0000-4000-8000-000000000005',repeat('5',64));
RESET ROLE;
-- Licence change and byte-for-byte restoration invalidate the binding and permit.
UPDATE public.enterprise_licences SET status='suspended' WHERE account_id='91000000-0000-4000-8000-000000000001';
UPDATE public.enterprise_licences SET status='active' WHERE account_id='91000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; a jsonb;
BEGIN
 SELECT * INTO p FROM public.enterprise_api_execution_permits WHERE permit_digest=repeat('5',64);
 SELECT proposed_action INTO a FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),p.id,repeat('5',64),p.binding_digest,a)->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Restored licence revived permit';END IF;
END $$;
SELECT public.test_runtime_issue('99100000-0000-4000-8000-000000000006',repeat('6',64));
RESET ROLE;
UPDATE public.enterprise_api_runtime_profiles SET enabled=false;
UPDATE public.enterprise_api_runtime_profiles SET enabled=true;
SET LOCAL ROLE service_role;
DO $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; a jsonb;
BEGIN
 SELECT * INTO p FROM public.enterprise_api_execution_permits WHERE permit_digest=repeat('6',64);
 SELECT proposed_action INTO a FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),p.id,repeat('6',64),p.binding_digest,a)->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Restored profile revived permit';END IF;
END $$;
SELECT public.test_runtime_issue('99100000-0000-4000-8000-000000000007',repeat('7',64));
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('f',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; a jsonb;
BEGIN
 SELECT * INTO p FROM public.enterprise_api_execution_permits WHERE permit_digest=repeat('7',64);
 SELECT proposed_action INTO a FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 IF public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),p.id,repeat('7',64),p.binding_digest,a) IS NOT NULL THEN RAISE EXCEPTION 'Revoked executor consumed';END IF;
 IF public.enterprise_api_revoke_execution_permit(repeat('f',64),gen_random_uuid(),p.id)->>'status' IS DISTINCT FROM 'revoked' THEN RAISE EXCEPTION 'Inactive executor cannot revoke';END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=NULL WHERE key_digest=repeat('f',64);
-- Disabled profile cannot issue even after otherwise complete review.
UPDATE public.enterprise_api_runtime_profiles SET enabled=false;
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb;
BEGIN
 r:=public.test_runtime_prepare(gen_random_uuid(),true);
 IF public.enterprise_api_issue_execution_permit(repeat('a',64),gen_random_uuid(),(r->>'authorization_id')::uuid,r->>'binding_digest',repeat('8',64))->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Disabled profile issued';END IF;
END $$;
RESET ROLE;
ROLLBACK;
