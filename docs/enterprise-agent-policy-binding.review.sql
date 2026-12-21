-- P0 Phase 8 + 10a review candidate. Isolated CI only, after enterprise-agent-input-revisions.review.sql.
-- An immutable input binding is not an approval or execution permit. Keep public
-- feature flag disabled until production-shaped Frankfurt validation.
CREATE TABLE public.enterprise_api_action_policy_bindings (
 authorization_id uuid PRIMARY KEY REFERENCES public.enterprise_api_action_requests(id) ON DELETE RESTRICT,
 input_digest text NOT NULL CHECK(input_digest ~ '^[0-9a-f]{64}$'),
 input_snapshot jsonb NOT NULL,
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.enterprise_api_action_policy_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_action_policy_bindings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_action_policy_bindings TO service_role;

-- Capture one consistent read snapshot (STABLE). Bound sizes deliberately fail
-- closed rather than evaluate a truncated set. Only service-role code can read
-- the full input snapshot: clients receive a minimal summary and binding digest.
CREATE FUNCTION public.enterprise_api_action_policy_inputs(p_authorization uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE w public.workspaces%ROWTYPE; g public.enterprise_api_agent_grants%ROWTYPE; ar public.enterprise_api_action_requests%ROWTYPE;
 policies jsonb; claims jsonb; reviews jsonb; inputs jsonb; revisions jsonb; row_hashes jsonb; source_hashes jsonb:='{}'; preflight jsonb;
 c record; review_count int; claim_count int; supported_count int:=0; contradicted_count int:=0; inconclusive_count int:=0; has_support boolean; has_contradiction boolean; has_inconclusive boolean;
BEGIN
 IF current_user<>'service_role' OR p_authorization IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO ar FROM public.enterprise_api_action_requests WHERE id=p_authorization;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO g FROM public.enterprise_api_agent_grants WHERE id=ar.agent_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT ws.* INTO w FROM public.workspaces ws JOIN public.enterprise_accounts e ON e.id=g.account_id AND e.organization_id=ws.organization_id
 WHERE ws.id=ar.decision_id AND ws.source='api' AND ws.api_origin_account_id=g.account_id AND NOT coalesce(ws.is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 revisions:=public.enterprise_api_input_revision_snapshot(w.id,w.organization_id,g.account_id,ar.id);
 IF revisions IS NULL THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]'::jsonb) INTO policies FROM (
  SELECT * FROM public.decision_governance_policies WHERE organization_id=w.organization_id AND is_active ORDER BY id LIMIT 101
 ) p;
 IF jsonb_array_length(policies)>100 THEN RETURN NULL; END IF;
 -- Include every policy-affecting record, not only the preflight's summary.
 SELECT coalesce(jsonb_agg(x.h ORDER BY x.h),'[]'::jsonb) INTO row_hashes FROM (
  SELECT encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') h FROM public.decision_financial_commitments f WHERE workspace_id=w.id LIMIT 501
 ) x;
 IF jsonb_array_length(row_hashes)>500 THEN RETURN NULL; END IF; source_hashes:=source_hashes||jsonb_build_object('financial_commitments',row_hashes);
 SELECT coalesce(jsonb_agg(x.h ORDER BY x.h),'[]'::jsonb) INTO row_hashes FROM (
  SELECT encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') h FROM public.decision_evidence_files f WHERE workspace_id=w.id LIMIT 501
 ) x;
 IF jsonb_array_length(row_hashes)>500 THEN RETURN NULL; END IF; source_hashes:=source_hashes||jsonb_build_object('evidence_files',row_hashes);
 SELECT coalesce(jsonb_agg(x.h ORDER BY x.h),'[]'::jsonb) INTO row_hashes FROM (
  SELECT encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') h FROM public.decision_claim_evidence f WHERE workspace_id=w.id LIMIT 501
 ) x;
 IF jsonb_array_length(row_hashes)>500 THEN RETURN NULL; END IF; source_hashes:=source_hashes||jsonb_build_object('claim_evidence',row_hashes);
 SELECT coalesce(jsonb_agg(x.h ORDER BY x.h),'[]'::jsonb) INTO row_hashes FROM (
  SELECT encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') h FROM public.domain_owners f WHERE workspace_id=w.id LIMIT 501
 ) x;
 IF jsonb_array_length(row_hashes)>500 THEN RETURN NULL; END IF; source_hashes:=source_hashes||jsonb_build_object('owners',row_hashes);
 SELECT coalesce(jsonb_agg(x.h ORDER BY x.h),'[]'::jsonb) INTO row_hashes FROM (
  SELECT encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') h FROM public.decision_outcome_plans f WHERE workspace_id=w.id LIMIT 501
 ) x;
 IF jsonb_array_length(row_hashes)>500 THEN RETURN NULL; END IF; source_hashes:=source_hashes||jsonb_build_object('outcome_plans',row_hashes);
 SELECT coalesce(jsonb_agg(x.h ORDER BY x.h),'[]'::jsonb) INTO row_hashes FROM (
  SELECT encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') h FROM public.decision_versions f WHERE workspace_id=w.id LIMIT 501
 ) x;
 IF jsonb_array_length(row_hashes)>500 THEN RETURN NULL; END IF; source_hashes:=source_hashes||jsonb_build_object('decision_versions',row_hashes);
 SELECT source_hashes||jsonb_build_object('lifecycle',encode(sha256(convert_to(to_jsonb(l)::text,'UTF8')),'hex')) INTO inputs FROM public.decision_lifecycles l WHERE workspace_id=w.id;
 IF inputs IS NULL THEN RETURN NULL; END IF; source_hashes:=inputs;
 SELECT source_hashes||jsonb_build_object('latest_risk_assessment',encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex')) INTO inputs FROM public.workspace_synthesis s WHERE workspace_id=w.id ORDER BY generated_at DESC NULLS LAST,id DESC LIMIT 1;
 source_hashes:=coalesce(inputs,source_hashes||jsonb_build_object('latest_risk_assessment',NULL));
 SELECT count(*) INTO claim_count FROM (SELECT 1 FROM public.decision_claims WHERE workspace_id=w.id LIMIT 101) x;
 IF claim_count>100 THEN RETURN NULL; END IF;
 SELECT count(*) INTO review_count FROM (SELECT 1 FROM public.enterprise_api_evidence_reviews WHERE account_id=g.account_id AND decision_id=w.id LIMIT 501) x;
 IF review_count>500 THEN RETURN NULL; END IF;
 claims:='[]';
 FOR c IN SELECT id,encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex') digest FROM public.decision_claims f WHERE workspace_id=w.id ORDER BY id LOOP
  -- A current contradiction is never erased by revoking a reviewer. Support is
  -- only current if the separately registered reviewer retains evidence-only
  -- authority and the attestation is no more than 24 hours old. This internal
  -- conservative freshness limit is not proof of actual source validity.
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'reviewer_id',r.reviewer_id,'verdict',r.verdict,'eligible',r.eligible) ORDER BY r.id),'[]'::jsonb),
    coalesce(bool_or(r.verdict='supported' AND r.eligible),false),
    coalesce(bool_or(r.verdict='contradicted'),false),
    coalesce(bool_or(r.verdict='inconclusive'),false)
  INTO reviews,has_support,has_contradiction,has_inconclusive FROM (
   SELECT er.id,er.reviewer_id,er.verdict,
    (er.created_at BETWEEN now()-interval '24 hours' AND now()
     AND er.reviewer_id=rg.id AND rg.account_id=g.account_id AND rg.key_id<>g.key_id
     AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes ks WHERE ks.key_id=rg.key_id AND ks.product_code<>'evidence_verification')
     AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_agent_grants ag WHERE ag.key_id=rg.key_id)
     AND EXISTS(SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,'evidence_verification') a WHERE a.account_id=rg.account_id AND a.key_id=rg.key_id)
     ) IS TRUE eligible
   FROM public.enterprise_api_evidence_reviews er
   JOIN public.enterprise_api_evidence_reviewers rg ON rg.id=er.reviewer_id
   JOIN public.enterprise_api_keys k ON k.id=rg.key_id AND k.account_id=rg.account_id
   WHERE er.account_id=g.account_id AND er.decision_id=w.id AND er.claim_id=c.id AND er.claim_digest=c.digest
  ) r;
  IF has_support THEN supported_count:=supported_count+1; END IF;
  IF has_contradiction THEN contradicted_count:=contradicted_count+1; END IF;
  IF has_inconclusive THEN inconclusive_count:=inconclusive_count+1; END IF;
  claims:=claims||jsonb_build_object('claim_id',c.id,'claim_digest',c.digest,'reviews',reviews);
 END LOOP;
 preflight:=public.enterprise_api_governance_preflight(w.id);
 IF preflight IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('ruleset','agent_policy_binding_v1','authorization_id',ar.id,
  'input_revisions',revisions,
  'decision_digest',encode(sha256(convert_to(to_jsonb(w)::text,'UTF8')),'hex'),
  'grant_digest',encode(sha256(convert_to(to_jsonb(g)::text,'UTF8')),'hex'),
  'action',ar.proposed_action,'policies',policies,'preflight',preflight-'evaluated_at',
  'source_hashes',source_hashes,'claims',claims,'claim_count',claim_count,'supported_claim_count',supported_count,
  'contradicted_claim_count',contradicted_count,'inconclusive_claim_count',inconclusive_count);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_action_policy_inputs(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_action_policy_inputs(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_request_bound_action(p_digest text,p_request uuid,p_decision uuid,p_action jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; k uuid; base jsonb; reserved jsonb; snap jsonb; bind jsonb; blockers jsonb; auth_id uuid; hash text; failure text;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 -- Explicit additional evidence scope; ordinary legacy authorization remains unchanged.
 SELECT account_id,key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'evidence_verification');
 IF NOT FOUND THEN RETURN NULL; END IF;
 BEGIN
  base:=public.enterprise_api_request_action(p_digest,p_request,p_decision,p_action);
  IF base IS NULL OR base->>'status' NOT IN ('review_required','denied') THEN RETURN base; END IF;
  auth_id:=(base->>'authorization_id')::uuid;
  reserved:=public.enterprise_api_reserve_request(p_digest,'evidence_verification',p_request);
  IF reserved->>'status' IS DISTINCT FROM 'accepted' THEN failure:=coalesce(reserved->>'status','unavailable'); RAISE SQLSTATE 'PD008'; END IF;
  IF (reserved->>'account_id')::uuid IS DISTINCT FROM a OR (reserved->>'key_id')::uuid IS DISTINCT FROM k THEN RAISE EXCEPTION 'Authorization changed'; END IF;
  snap:=public.enterprise_api_action_policy_inputs(auth_id);
  IF snap IS NULL THEN failure:='unavailable'; RAISE SQLSTATE 'PD008'; END IF;
  hash:=encode(sha256(convert_to(snap::text,'UTF8')),'hex');
  -- Reuse the current preflight (human policy applicability and prerequisites).
  -- Its result cannot waive an unresolved input, missing policy, evidence
  -- contradiction, identity separation or approval. No positive permit exists.
  blockers:=coalesce(snap->'preflight'->'blockers','[]'::jsonb);
  IF jsonb_array_length(coalesce(snap->'preflight'->'applied_policies','[]'::jsonb))=0 THEN blockers:=blockers||jsonb_build_object('code','NO_APPLICABLE_POLICY'); END IF;
  IF (snap->>'contradicted_claim_count')::int>0 THEN blockers:=blockers||jsonb_build_object('code','CURRENT_EVIDENCE_CONTRADICTED'); END IF;
  IF (snap->>'inconclusive_claim_count')::int>0 THEN blockers:=blockers||jsonb_build_object('code','CURRENT_EVIDENCE_INCONCLUSIVE'); END IF;
  IF (snap->>'claim_count')::int>(snap->>'supported_claim_count')::int OR
   ((snap->>'claim_count')::int=0 AND EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'preflight'->'requirements') AS r WHERE r->>'supporting_evidence' IS NOT NULL)) THEN
   blockers:=blockers||jsonb_build_object('code','CURRENT_SUPPORTED_ATTESTATION_MISSING'); END IF;
  IF (snap->>'claim_count')::int>0 THEN blockers:=blockers||jsonb_build_object('code','INDEPENDENT_SOURCE_TRUST_UNESTABLISHED'); END IF;
  -- External action digest and amount are still agent assertions, and the same
  -- organizational policy can require recorded financial commitments. No
  -- currency conversion or caller assertions are accepted as independent proof.
  blockers:=blockers||jsonb_build_object('code','EXTERNAL_ACTION_NOT_INDEPENDENTLY_VERIFIED')||jsonb_build_object('code','BINDING_APPROVAL_NOT_GRANTED');
  bind:=jsonb_build_object('ruleset','agent_policy_binding_v1','binding_digest',hash,'captured_at',now(),
   'gate_status',CASE WHEN base->>'status'='denied' OR (snap->>'contradicted_claim_count')::int>0 THEN 'denied' ELSE 'review_required' END,
   'policy_count',jsonb_array_length(snap->'policies'),'applied_policy_count',jsonb_array_length(snap->'preflight'->'applied_policies'),
   'required_approver_count',coalesce((snap->'preflight'->>'min_independent_approvers')::int,0),
   'claim_count',snap->'claim_count','supported_claim_count',snap->'supported_claim_count',
   'contradicted_claim_count',snap->'contradicted_claim_count','inconclusive_claim_count',snap->'inconclusive_claim_count',
   'blockers',blockers,'execution_allowed',false);
  -- Do not disclose policy IDs in the response: the account’s evidence and
  -- assurance contracts authorize summary, not raw policy definitions.
  SELECT coalesce(jsonb_agg(jsonb_build_object('code',b->>'code')),'[]'::jsonb) INTO blockers FROM jsonb_array_elements(bind->'blockers') b;
  bind:=bind||jsonb_build_object('blockers',blockers);
  INSERT INTO public.enterprise_api_action_policy_bindings(authorization_id,input_digest,input_snapshot,result) VALUES(auth_id,hash,snap,bind);
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(p_decision,'team_note','system','enterprise_api:policy',jsonb_build_object('action','api_action_policy_bound','authorization_id',auth_id,'request_id',p_request,'account_id',a,'credential_id',k,'binding_digest',hash,'gate_status',bind->>'gate_status','execution_allowed',false));
  RETURN base||jsonb_build_object('policy_binding',bind,'matches_current_inputs',true);
 EXCEPTION WHEN SQLSTATE 'PD008' THEN RETURN jsonb_build_object('status',failure,'execution_allowed',false);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_request_bound_action(text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_request_bound_action(text,uuid,uuid,jsonb) TO service_role;

-- Re-check current tenant, key, all scopes, monotonic revisions, policy content, decision inputs,
-- and reviewer eligibility whenever recovering a bound authorization. A match
-- is historical read-time observation, not an execution-time authorization.
CREATE FUNCTION public.enterprise_api_read_bound_action(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE base jsonb; snap jsonb; binding public.enterprise_api_action_policy_bindings%ROWTYPE; auth_id uuid;
BEGIN
 IF current_user<>'service_role' OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,'evidence_verification')) THEN RETURN NULL; END IF;
 base:=public.enterprise_api_read_action_request(p_digest,p_request);
 IF base IS NULL THEN RETURN NULL; END IF;
 auth_id:=(base->>'authorization_id')::uuid;
 SELECT * INTO binding FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=auth_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 snap:=public.enterprise_api_action_policy_inputs(auth_id);
 RETURN base||jsonb_build_object('policy_binding',binding.result,'matches_current_inputs',coalesce(encode(sha256(convert_to(snap::text,'UTF8')),'hex')=binding.input_digest,false));
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_bound_action(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_bound_action(text,uuid) TO service_role;
