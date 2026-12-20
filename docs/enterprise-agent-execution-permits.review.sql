-- P0 Phase 10c review candidate. Isolated CI only, after Phase 10b.
-- Requires the Phase 10a revision writer's matching exclusive advisory locks.
-- No profile is provisioned by this file. No public/admin profile mutation RPC.
-- A database owner must establish independent source and executor trust and
-- validate the exact explicitly supported policy profile before enrollment.
DO $$
BEGIN
 IF position('913761' in pg_get_functiondef('public.enterprise_api_advance_input_revision()'::regprocedure))=0 THEN
  RAISE EXCEPTION 'Phase 10a revision lock writer must be installed before permit candidate';
 END IF;
END $$;
CREATE TABLE public.enterprise_api_runtime_profiles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 agent_id uuid NOT NULL UNIQUE REFERENCES public.enterprise_api_agent_grants(id) ON DELETE RESTRICT,
 executor_key_id uuid NOT NULL UNIQUE,
 verifier_id uuid NOT NULL REFERENCES public.enterprise_api_action_verifiers(id) ON DELETE RESTRICT,
 policy_digest text NOT NULL CHECK(policy_digest ~ '^[0-9a-f]{64}$'),
 action_code text NOT NULL CHECK(action_code ~ '^[a-z][a-z0-9_.-]{2,79}$'),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 max_amount_minor bigint NOT NULL CHECK(max_amount_minor BETWEEN 0 AND 1000000000000),
 source_validation_reference text NOT NULL CHECK(length(btrim(source_validation_reference)) BETWEEN 1 AND 500),
 policy_validation_reference text NOT NULL CHECK(length(btrim(policy_validation_reference)) BETWEEN 1 AND 500),
 executor_validation_reference text NOT NULL CHECK(length(btrim(executor_validation_reference)) BETWEEN 1 AND 500),
 enabled boolean NOT NULL DEFAULT false,
 valid_until timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(executor_key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT
);
ALTER TABLE public.enterprise_api_runtime_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_runtime_profiles FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.enterprise_api_runtime_profiles TO service_role;
CREATE TRIGGER enterprise_api_input_revision_row AFTER INSERT OR UPDATE OR DELETE ON public.enterprise_api_runtime_profiles
 FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_advance_input_revision('account','account_id');
CREATE TRIGGER enterprise_api_input_revision_truncate AFTER TRUNCATE ON public.enterprise_api_runtime_profiles
 FOR EACH STATEMENT EXECUTE FUNCTION public.enterprise_api_advance_input_revision();

CREATE TABLE public.enterprise_api_execution_permits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 authorization_id uuid NOT NULL UNIQUE REFERENCES public.enterprise_api_action_policy_bindings(authorization_id) ON DELETE RESTRICT,
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 agent_key_id uuid NOT NULL,
 executor_key_id uuid NOT NULL,
 profile_id uuid NOT NULL REFERENCES public.enterprise_api_runtime_profiles(id) ON DELETE RESTRICT,
 verifier_id uuid NOT NULL REFERENCES public.enterprise_api_action_verifiers(id) ON DELETE RESTRICT,
 verifier_public_key_hex text NOT NULL CHECK(verifier_public_key_hex ~ '^[0-9a-f]{64}$'),
 binding_digest text NOT NULL CHECK(binding_digest ~ '^[0-9a-f]{64}$'),
 permit_digest text NOT NULL UNIQUE CHECK(permit_digest ~ '^[0-9a-f]{64}$'),
 request_id uuid NOT NULL,
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '30 seconds'),
 FOREIGN KEY(agent_key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT,
 FOREIGN KEY(executor_key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT,
 CHECK(agent_key_id<>executor_key_id),
 UNIQUE(account_id,request_id)
);
ALTER TABLE public.enterprise_api_execution_permits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_execution_permits FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_execution_permits TO service_role;
CREATE TABLE public.enterprise_api_execution_permit_terminals (
 permit_id uuid PRIMARY KEY REFERENCES public.enterprise_api_execution_permits(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN ('consumed','revoked')),
 actor_key_id uuid NOT NULL REFERENCES public.enterprise_api_keys(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL
);
ALTER TABLE public.enterprise_api_execution_permit_terminals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_execution_permit_terminals FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_execution_permit_terminals TO service_role;

-- Lock the same source scopes that every tracked mutation locks exclusively.
-- Take the receipt lock first (same lock as human/source observations), then
-- shared revision locks in stable order. READ COMMITTED is required so the
-- next statement observes any changes committed while waiting. Missing counter
-- rows are covered by advisory locks too. A concurrent writer may deadlock;
-- PostgreSQL aborts a transaction, and no positive response is returned.
CREATE FUNCTION public.enterprise_api_lock_runtime_inputs(p_authorization uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE s record; lock_id bigint;
BEGIN
 IF current_user<>'service_role' OR p_authorization IS NULL OR current_setting('transaction_isolation')<>'read committed' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_authorization::text,913760));
 SELECT r.decision_id,g.account_id,a.organization_id INTO s
 FROM public.enterprise_api_action_requests r JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id JOIN public.enterprise_accounts a ON a.id=g.account_id
 WHERE r.id=p_authorization AND a.organization_id IS NOT NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 FOR lock_id IN SELECT DISTINCT hashtextextended(k,913761) FROM unnest(ARRAY[
  'decision:'||s.decision_id::text,'account:'||s.account_id::text,'organization:'||s.organization_id::text,'authorization:'||p_authorization::text,
  'product:decision_ledger','product:decision_assurance','product:delegation_of_authority','product:evidence_verification','maintenance:all'
 ]) t(k) ORDER BY 1 LOOP
  PERFORM pg_advisory_xact_lock_shared(lock_id);
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_lock_runtime_inputs(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_lock_runtime_inputs(uuid) TO service_role;

-- Recheck actual wall-clock scope validity after waits, not just transaction
-- start now(). Return the earliest end across every required scope, including
-- licence, contract, key and entitlement. No quota reservation on read.
CREATE FUNCTION public.enterprise_api_runtime_scopes_until(p_account uuid,p_key uuid,p_products text[],p_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT CASE WHEN count(DISTINCT e.product_code)=cardinality(p_products) THEN min(least(k.expires_at,e.valid_until,((c.end_date+1)::timestamp AT TIME ZONE 'UTC'),l.expiry)) ELSE NULL END
 FROM public.enterprise_api_keys k
 JOIN public.enterprise_api_key_scopes s ON s.key_id=k.id AND s.account_id=k.account_id
 JOIN public.enterprise_api_entitlements e ON e.account_id=s.account_id AND e.product_code=s.product_code
 JOIN public.enterprise_api_products p ON p.code=e.product_code
 JOIN public.enterprise_accounts a ON a.id=k.account_id
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id
 CROSS JOIN LATERAL (SELECT max((x.access_end+1)::timestamp AT TIME ZONE 'UTC') expiry FROM public.enterprise_licences x
  WHERE x.account_id=e.account_id AND x.organization_id=a.organization_id AND x.contract_id=e.contract_id AND x.status='active'
  AND x.access_start<=(p_at AT TIME ZONE 'UTC')::date AND x.access_end>=(p_at AT TIME ZONE 'UTC')::date) l
 WHERE current_user='service_role' AND k.id=p_key AND k.account_id=p_account AND s.product_code=ANY(p_products)
 AND k.revoked_at IS NULL AND k.expires_at>p_at AND e.enabled AND p.enabled AND p.runtime_ready AND e.valid_from<=p_at AND e.valid_until>p_at
 AND a.status='active' AND c.status='active' AND c.start_date<=(p_at AT TIME ZONE 'UTC')::date AND c.end_date>=(p_at AT TIME ZONE 'UTC')::date AND l.expiry>p_at;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_runtime_scopes_until(uuid,uuid,text[],timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_runtime_scopes_until(uuid,uuid,text[],timestamptz) TO service_role;

-- Deliberately narrow validated pilot evaluator. Reject all claims and every
-- threshold, risk qualifier or additional prerequisite; reject unknown
-- blockers, inactive/non-applicable policies and unreviewed policy definitions.
-- A signed match alone is insufficient. The private owner-enrolled profile
-- identifies the exact validated signer, executor, policy set and action cap.
-- Returns only private gate data. No positive permit if profile absent.
CREATE FUNCTION public.enterprise_api_runtime_gate(p_authorization uuid,p_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b public.enterprise_api_action_policy_bindings%ROWTYPE; r public.enterprise_api_action_requests%ROWTYPE; g public.enterprise_api_agent_grants%ROWTYPE;
 profile public.enterprise_api_runtime_profiles%ROWTYPE; v public.enterprise_api_action_verifiers%ROWTYPE; o public.enterprise_api_action_observations%ROWTYPE;
 human jsonb; source jsonb; policies jsonb; agent_until timestamptz; executor_until timestamptz; verifier_until timestamptz; deadline timestamptz;
BEGIN
 IF current_user<>'service_role' OR p_authorization IS NULL OR p_at IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=p_authorization;
 IF NOT FOUND OR b.result->>'gate_status' IS DISTINCT FROM 'review_required' OR NOT public.enterprise_api_observation_binding_current(p_authorization) THEN RETURN NULL; END IF;
 SELECT * INTO r FROM public.enterprise_api_action_requests WHERE id=p_authorization;
 SELECT * INTO g FROM public.enterprise_api_agent_grants WHERE id=r.agent_id;
 IF r.result->>'status' IS DISTINCT FROM 'review_required' OR r.proposed_action->>'action_code' IS DISTINCT FROM g.action_code
 OR r.proposed_action->>'currency' IS DISTINCT FROM g.currency OR (r.proposed_action->>'amount_minor')::numeric>g.max_amount_minor THEN RETURN NULL; END IF;
 SELECT * INTO profile FROM public.enterprise_api_runtime_profiles WHERE agent_id=g.id AND account_id=g.account_id AND enabled AND valid_until>p_at;
 IF NOT FOUND OR profile.action_code IS DISTINCT FROM g.action_code OR profile.currency IS DISTINCT FROM g.currency
 OR (r.proposed_action->>'amount_minor')::numeric>profile.max_amount_minor OR profile.executor_key_id=g.key_id THEN RETURN NULL; END IF;
 policies:=b.input_snapshot->'policies';
 IF jsonb_typeof(policies) IS DISTINCT FROM 'array' OR jsonb_array_length(policies)=0
 OR profile.policy_digest IS DISTINCT FROM encode(sha256(convert_to(policies::text,'UTF8')),'hex')
 OR jsonb_array_length(policies) IS DISTINCT FROM jsonb_array_length(b.input_snapshot->'preflight'->'applied_policies')
 OR (b.input_snapshot->>'claim_count')::int IS DISTINCT FROM 0 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(policies) p WHERE
  p->>'financial_threshold' IS NOT NULL OR p->>'financial_currency' IS NOT NULL OR p->>'risk_classification' IS NOT NULL
  OR p->>'require_accountable_owner' IS DISTINCT FROM 'false' OR p->>'require_supporting_evidence' IS DISTINCT FROM 'false'
  OR p->>'require_outcome_commitments' IS DISTINCT FROM 'false' OR p->>'require_risk_assessment' IS DISTINCT FROM 'false'
  OR coalesce((p->>'min_independent_approvers')::int,0)<1 OR jsonb_typeof(p->'designated_authorities') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'designated_authorities')=0
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.input_snapshot->'preflight'->'applied_policies') x WHERE x->>'policy_id'=p->>'id')
 ) THEN RETURN NULL; END IF;
 IF jsonb_typeof(b.result->'blockers') IS DISTINCT FROM 'array' OR EXISTS(
  SELECT 1 FROM jsonb_array_elements(b.result->'blockers') x WHERE x->>'code' IS NULL OR x->>'code' NOT IN
   ('DESIGNATED_AUTHORITY_REVIEW_REQUIRED','INDEPENDENT_APPROVAL_REQUIRED','EXTERNAL_ACTION_NOT_INDEPENDENTLY_VERIFIED','BINDING_APPROVAL_NOT_GRANTED')
 ) THEN RETURN NULL; END IF;
 human:=public.enterprise_api_bound_human_review_summary(p_authorization);
 IF human->>'status' IS DISTINCT FROM 'required_reviews_recorded' OR human->>'matches_current_inputs' IS DISTINCT FROM 'true'
 OR (human->>'current_approval_count')::int<(human->>'required_review_count')::int OR (human->>'rejection_count')::int<>0 OR (human->>'escalation_count')::int<>0 THEN RETURN NULL; END IF;
 source:=public.enterprise_api_action_observation_summary(p_authorization);
 IF source->>'status' IS DISTINCT FROM 'source_match_recorded' OR (source->>'mismatch_count')::int<>0 THEN RETURN NULL; END IF;
 SELECT * INTO v FROM public.enterprise_api_action_verifiers WHERE id=profile.verifier_id AND account_id=g.account_id;
 IF NOT FOUND OR v.key_id IN (g.key_id,profile.executor_key_id) THEN RETURN NULL; END IF;
 SELECT * INTO o FROM public.enterprise_api_action_observations WHERE authorization_id=p_authorization AND verifier_id=v.id AND account_id=g.account_id
  AND binding_digest=b.input_digest AND verdict='matched' AND public_key_hex=v.public_key_hex
  AND observed_at BETWEEN p_at-interval '5 minutes' AND p_at+interval '30 seconds' AND observation->'observed_action'=r.proposed_action;
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- Neither the executor nor verifier may double as an agent or claim reviewer.
 IF EXISTS(SELECT 1 FROM public.enterprise_api_agent_grants WHERE key_id IN (profile.executor_key_id,v.key_id))
 OR EXISTS(SELECT 1 FROM public.enterprise_api_evidence_reviewers WHERE key_id IN (profile.executor_key_id,v.key_id))
 OR EXISTS(SELECT 1 FROM public.enterprise_api_action_verifiers WHERE key_id=profile.executor_key_id)
 OR EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes WHERE key_id=profile.executor_key_id AND product_code<>'delegation_of_authority')
 OR EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes WHERE key_id=v.key_id AND product_code<>'evidence_verification') THEN RETURN NULL; END IF;
 agent_until:=public.enterprise_api_runtime_scopes_until(g.account_id,g.key_id,ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification'],p_at);
 executor_until:=public.enterprise_api_runtime_scopes_until(g.account_id,profile.executor_key_id,ARRAY['delegation_of_authority'],p_at);
 verifier_until:=public.enterprise_api_runtime_scopes_until(g.account_id,v.key_id,ARRAY['evidence_verification'],p_at);
 IF agent_until IS NULL OR executor_until IS NULL OR verifier_until IS NULL THEN RETURN NULL; END IF;
 deadline:=least(agent_until,executor_until,verifier_until,profile.valid_until,o.observed_at+interval '5 minutes');
 IF deadline<=p_at THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('profile_id',profile.id,'account_id',g.account_id,'agent_key_id',g.key_id,'executor_key_id',profile.executor_key_id,'verifier_id',v.id,'verifier_public_key_hex',v.public_key_hex,'binding_digest',b.input_digest,'deadline',deadline);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_runtime_gate(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_runtime_gate(uuid,timestamptz) TO service_role;

-- Agent issue: only the original agent, never the independent executor.
-- Issue a digest of a high-entropy Edge-generated token only once. The issued
-- token is not execution permission: it must be consumed by the bound executor.
CREATE FUNCTION public.enterprise_api_issue_execution_permit(p_digest text,p_request uuid,p_authorization uuid,p_binding_digest text,p_permit_digest text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE g public.enterprise_api_agent_grants%ROWTYPE; r public.enterprise_api_action_requests%ROWTYPE; gate jsonb; q jsonb; t timestamptz; exp timestamptz; permit uuid; failure text;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_authorization IS NULL THEN RETURN NULL; END IF;
 IF p_binding_digest IS NULL OR p_binding_digest !~ '^[0-9a-f]{64}$' OR p_permit_digest IS NULL OR p_permit_digest !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END IF;
 SELECT ag.* INTO g FROM public.enterprise_api_agent_grants ag JOIN public.enterprise_api_action_requests ar ON ar.agent_id=ag.id
 JOIN public.enterprise_api_authorize(p_digest,'delegation_of_authority') a ON a.key_id=ag.key_id AND a.account_id=ag.account_id WHERE ar.id=p_authorization;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT public.enterprise_api_lock_runtime_inputs(p_authorization) THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_execution_permits WHERE authorization_id=p_authorization) THEN RETURN jsonb_build_object('status','duplicate','execution_allowed',false); END IF;
 BEGIN
  t:=clock_timestamp();gate:=public.enterprise_api_runtime_gate(p_authorization,t);
  IF gate IS NULL OR gate->>'binding_digest' IS DISTINCT FROM p_binding_digest OR gate->>'agent_key_id' IS DISTINCT FROM g.key_id::text THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
  q:=public.enterprise_api_reserve_request(p_digest,'delegation_of_authority',p_request);
  IF q->>'status' IS DISTINCT FROM 'accepted' THEN failure:=coalesce(q->>'status','unavailable');RAISE SQLSTATE 'PD012';END IF;
  t:=clock_timestamp();gate:=public.enterprise_api_runtime_gate(p_authorization,t);
  IF gate IS NULL OR gate->>'binding_digest' IS DISTINCT FROM p_binding_digest OR gate->>'agent_key_id' IS DISTINCT FROM g.key_id::text
   OR q->>'account_id' IS DISTINCT FROM g.account_id::text OR q->>'key_id' IS DISTINCT FROM g.key_id::text THEN failure:='blocked';RAISE SQLSTATE 'PD012';END IF;
  exp:=least(t+interval '30 seconds',(gate->>'deadline')::timestamptz);
  SELECT * INTO r FROM public.enterprise_api_action_requests WHERE id=p_authorization;
  INSERT INTO public.enterprise_api_execution_permits(authorization_id,account_id,agent_key_id,executor_key_id,profile_id,verifier_id,verifier_public_key_hex,binding_digest,permit_digest,request_id,created_at,expires_at)
  VALUES(p_authorization,g.account_id,g.key_id,(gate->>'executor_key_id')::uuid,(gate->>'profile_id')::uuid,(gate->>'verifier_id')::uuid,gate->>'verifier_public_key_hex',p_binding_digest,p_permit_digest,p_request,t,exp) RETURNING id INTO permit;
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload) VALUES(r.decision_id,'team_note','system','enterprise_api:permit',
   jsonb_build_object('action','api_execution_permit_issued','authorization_id',p_authorization,'permit_id',permit,'account_id',g.account_id,'binding_digest',p_binding_digest,'expires_at',exp,'execution_allowed',false));
  RETURN jsonb_build_object('status','issued','permit_id',permit,'authorization_id',p_authorization,'binding_digest',p_binding_digest,'expires_at',exp,'execution_allowed',false,'approval_status','consumption_required');
 EXCEPTION WHEN SQLSTATE 'PD012' THEN RETURN jsonb_build_object('status',failure,'execution_allowed',false);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_issue_execution_permit(text,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_issue_execution_permit(text,uuid,uuid,text,text) TO service_role;

-- Executor checkout: compare the token digest AND executor credential AND
-- exact action metadata/digest. Only the single inserted consumption receipt
-- is positive, while all locks remain held through the database commit.
CREATE FUNCTION public.enterprise_api_consume_execution_permit(p_digest text,p_request uuid,p_permit uuid,p_permit_digest text,p_binding_digest text,p_action jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; r public.enterprise_api_action_requests%ROWTYPE; gate jsonb; q jsonb; t timestamptz; failure text;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_permit IS NULL THEN RETURN NULL; END IF;
 SELECT ep.* INTO p FROM public.enterprise_api_execution_permits ep JOIN public.enterprise_api_authorize(p_digest,'delegation_of_authority') a
 ON a.key_id=ep.executor_key_id AND a.account_id=ep.account_id WHERE ep.id=p_permit AND ep.permit_digest=p_permit_digest;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT public.enterprise_api_lock_runtime_inputs(p.authorization_id) THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_execution_permit_terminals WHERE permit_id=p_permit) THEN RETURN jsonb_build_object('status','terminal','execution_allowed',false); END IF;
 IF p.binding_digest IS DISTINCT FROM p_binding_digest THEN RETURN jsonb_build_object('status','stale','execution_allowed',false); END IF;
 SELECT * INTO r FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 IF p_action IS DISTINCT FROM r.proposed_action THEN RETURN jsonb_build_object('status','action_mismatch','execution_allowed',false); END IF;
 BEGIN
  t:=clock_timestamp();
  IF p.expires_at<=t THEN RETURN jsonb_build_object('status','expired','execution_allowed',false); END IF;
  gate:=public.enterprise_api_runtime_gate(p.authorization_id,t);
  IF gate IS NULL OR gate->>'profile_id' IS DISTINCT FROM p.profile_id::text OR gate->>'executor_key_id' IS DISTINCT FROM p.executor_key_id::text OR gate->>'binding_digest' IS DISTINCT FROM p.binding_digest THEN RETURN jsonb_build_object('status','stale','execution_allowed',false); END IF;
  q:=public.enterprise_api_reserve_request(p_digest,'delegation_of_authority',p_request);
  IF q->>'status' IS DISTINCT FROM 'accepted' THEN failure:=coalesce(q->>'status','unavailable');RAISE SQLSTATE 'PD012';END IF;
  t:=clock_timestamp(); gate:=public.enterprise_api_runtime_gate(p.authorization_id,t);
  IF p.expires_at<=t THEN failure:='expired';RAISE SQLSTATE 'PD012';END IF;
  IF gate IS NULL OR gate->>'profile_id' IS DISTINCT FROM p.profile_id::text OR gate->>'executor_key_id' IS DISTINCT FROM p.executor_key_id::text OR gate->>'binding_digest' IS DISTINCT FROM p.binding_digest
  OR q->>'account_id' IS DISTINCT FROM p.account_id::text OR q->>'key_id' IS DISTINCT FROM p.executor_key_id::text THEN failure:='stale';RAISE SQLSTATE 'PD012';END IF;
  INSERT INTO public.enterprise_api_execution_permit_terminals(permit_id,status,actor_key_id,request_id,recorded_at)
  VALUES(p.id,'consumed',p.executor_key_id,p_request,t);
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload) VALUES(r.decision_id,'team_note','system','enterprise_api:permit',
   jsonb_build_object('action','api_execution_permit_consumed','authorization_id',p.authorization_id,'permit_id',p.id,'account_id',p.account_id,'binding_digest',p.binding_digest,'action_digest',r.proposed_action->>'action_digest','execution_allowed',true,'execution_status','not_observed'));
  RETURN jsonb_build_object('status','consumed','permit_id',p.id,'authorization_id',p.authorization_id,'binding_digest',p.binding_digest,'action_digest',r.proposed_action->>'action_digest','expires_at',least(p.expires_at,(gate->>'deadline')::timestamptz),'consumed_at',t,'execution_allowed',true,'execution_status','not_observed');
 EXCEPTION WHEN SQLSTATE 'PD012' THEN RETURN jsonb_build_object('status',failure,'execution_allowed',false);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_consume_execution_permit(text,uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_consume_execution_permit(text,uuid,uuid,text,text,jsonb) TO service_role;

-- Emergency revocation: possession of the exact issuing or executor key.
-- Revocation remains possible for an inactive credential and cannot reopen or
-- reverse a consumed request. It costs no quota and reveals no secret.
CREATE FUNCTION public.enterprise_api_revoke_execution_permit(p_digest text,p_request uuid,p_permit uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; actor uuid; d uuid; t timestamptz;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_permit IS NULL THEN RETURN NULL; END IF;
 SELECT ep.* INTO p FROM public.enterprise_api_execution_permits ep JOIN public.enterprise_api_keys k
 ON k.account_id=ep.account_id AND k.id IN (ep.agent_key_id,ep.executor_key_id) WHERE ep.id=p_permit AND k.key_digest=p_digest;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT k.id INTO actor FROM public.enterprise_api_keys k WHERE k.key_digest=p_digest AND k.account_id=p.account_id AND k.id IN (p.agent_key_id,p.executor_key_id);
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p.authorization_id::text,913760));
 IF EXISTS(SELECT 1 FROM public.enterprise_api_execution_permit_terminals WHERE permit_id=p_permit) THEN RETURN jsonb_build_object('status','terminal','execution_allowed',false); END IF;
 t:=clock_timestamp();
 INSERT INTO public.enterprise_api_execution_permit_terminals(permit_id,status,actor_key_id,request_id,recorded_at) VALUES(p.id,'revoked',actor,p_request,t);
 SELECT decision_id INTO d FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload) VALUES(d,'team_note','system','enterprise_api:permit',
  jsonb_build_object('action','api_execution_permit_revoked','authorization_id',p.authorization_id,'permit_id',p.id,'account_id',p.account_id,'execution_allowed',false));
 RETURN jsonb_build_object('status','revoked','permit_id',p.id,'execution_allowed',false);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_revoke_execution_permit(text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_revoke_execution_permit(text,uuid,uuid) TO service_role;

-- Read-only agent projection, never repeat a positive consume response.
CREATE FUNCTION public.enterprise_api_execution_permit_summary(p_authorization uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; terminal text; gate jsonb; t timestamptz:=statement_timestamp(); state text;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.enterprise_api_execution_permits WHERE authorization_id=p_authorization;
 IF NOT FOUND THEN
  gate:=public.enterprise_api_runtime_gate(p_authorization,t);
  RETURN jsonb_build_object('status',CASE WHEN gate IS NULL THEN 'blocked' ELSE 'ready_to_issue' END,'execution_allowed',false);
 END IF;
 SELECT status INTO terminal FROM public.enterprise_api_execution_permit_terminals WHERE permit_id=p.id;
 IF terminal IS NOT NULL THEN state:=terminal;
 ELSIF p.expires_at<=t THEN state:='expired';
 ELSE gate:=public.enterprise_api_runtime_gate(p_authorization,t);state:=CASE WHEN gate IS NULL OR gate->>'binding_digest' IS DISTINCT FROM p.binding_digest OR gate->>'profile_id' IS DISTINCT FROM p.profile_id::text THEN 'stale' ELSE 'issued' END; END IF;
 RETURN jsonb_build_object('status',state,'permit_id',p.id,'expires_at',p.expires_at,'execution_allowed',false,'execution_status','not_observed');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_execution_permit_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_execution_permit_summary(uuid) TO service_role;
CREATE FUNCTION public.enterprise_api_read_bound_action_with_permit(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b jsonb; s jsonb;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 b:=public.enterprise_api_read_bound_action_with_observation(p_digest,p_request,true);
 IF b IS NULL THEN RETURN NULL; END IF;
 s:=public.enterprise_api_execution_permit_summary((b->>'authorization_id')::uuid);
 RETURN b||jsonb_build_object('execution_permit',s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_bound_action_with_permit(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_bound_action_with_permit(text,uuid) TO service_role;
