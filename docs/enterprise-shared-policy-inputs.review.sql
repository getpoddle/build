-- Review candidate. Install after API registration, before policy-binding
-- tests. The native app RPC preserves its authenticated caller, existing
-- approval-cycle authority and trusted server-generated evaluation records.
BEGIN;
DO $guard$
DECLARE native_rpc regprocedure:=to_regprocedure('public.evaluate_decision_governance_policies(uuid,integer,boolean)');
BEGIN
 IF native_rpc IS NOT NULL THEN
  IF md5(pg_get_functiondef(native_rpc)) <> '853d9c1108d69d94e0dc0ca37f9caec3'
  THEN RAISE EXCEPTION 'Native evaluator changed since Frankfurt review; refresh parity candidate before installation'; END IF;
 END IF;
END $guard$;
-- A single rule evaluator for current and bound policy applicability.
-- No caller identity is accepted, no app impersonation, and no authority is
-- granted. The calling native app/API entry point performs its own access check.
CREATE FUNCTION public.decision_policy_input_check(p_workspace uuid,p_threshold numeric,p_currency text,p_risk text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $rules$
DECLARE n bigint; total numeric; invalid bigint; risk jsonb; sev integer; unknown_sev bigint; risk_state text; risk_valid boolean; code text;
BEGIN
 SELECT risk_signals INTO risk FROM public.workspace_synthesis WHERE workspace_id=p_workspace ORDER BY generated_at DESC NULLS LAST,id DESC LIMIT 1;
 IF NOT FOUND THEN risk_state:='RISK_DATA_MISSING';
 ELSIF jsonb_typeof(risk) IS DISTINCT FROM 'array' THEN risk_state:='RISK_DATA_UNRELIABLE';
 ELSE
  SELECT max(CASE r->>'severity' WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END),
    count(*) FILTER(WHERE coalesce(r->>'severity','') NOT IN ('low','medium','high','critical'))
  INTO sev,unknown_sev FROM jsonb_array_elements(risk) r;
  IF sev IS NULL OR unknown_sev>0 THEN risk_state:='RISK_DATA_UNRELIABLE'; END IF;
 END IF;
 risk_valid:=risk_state IS NULL;
 IF p_threshold IS NOT NULL THEN
  SELECT count(*),coalesce(sum(amount) FILTER(WHERE upper(btrim(currency))=upper(btrim(p_currency))),0),
   count(*) FILTER(WHERE currency IS NULL OR nullif(btrim(currency),'') IS NULL OR upper(btrim(currency)) IS DISTINCT FROM upper(btrim(p_currency)))
  INTO n,total,invalid FROM public.decision_financial_commitments WHERE workspace_id=p_workspace;
  IF n=0 THEN code:='FINANCIAL_INFO_MISSING';
  ELSIF invalid>0 OR nullif(btrim(p_currency),'') IS NULL THEN code:='CURRENCY_MISMATCH';
  ELSIF p_threshold::text IN ('NaN','Infinity','-Infinity') OR EXISTS(
   SELECT 1 FROM public.decision_financial_commitments WHERE workspace_id=p_workspace AND (amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity'))
  ) THEN code:='FINANCIAL_DATA_UNRELIABLE';
  ELSIF total<p_threshold THEN RETURN jsonb_build_object('applies',false,'risk_assessment_valid',risk_valid,'blocker',NULL);
  END IF;
 END IF;
 IF code IS NULL AND p_risk IS NOT NULL THEN
  IF p_risk NOT IN ('low','medium','high','critical') THEN code:='RISK_DATA_UNRELIABLE';
  ELSIF NOT risk_valid THEN code:=risk_state;
  ELSIF sev < (CASE p_risk WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END) THEN
   RETURN jsonb_build_object('applies',false,'risk_assessment_valid',risk_valid,'blocker',NULL);
  END IF;
 END IF;
 RETURN jsonb_build_object('applies',code IS NULL,'risk_assessment_valid',risk_valid,'blocker',code);
END $rules$;
REVOKE ALL ON FUNCTION public.decision_policy_input_check(uuid,numeric,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.decision_policy_input_check(uuid,numeric,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.evaluate_decision_governance_policies(p_workspace_id uuid, p_approval_cycle integer DEFAULT NULL::integer, p_bound boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_ws public.workspaces%ROWTYPE;
v_org_role text;
v_ws_role text;
v_policy record;
v_applied jsonb := '[]'::jsonb;
v_blockers jsonb := '[]'::jsonb;
v_applies boolean;
v_gate jsonb;
v_gate_code text;
v_req_owner boolean := false;
v_req_owner_sat boolean := true;
v_req_evidence boolean := false;
v_req_evidence_sat boolean := true;
v_req_outcome boolean := false;
v_req_outcome_sat boolean := true;
v_req_risk boolean := false;
v_req_risk_sat boolean := true;
v_min_approvers integer := 0;
v_authorities uuid[] := '{}'::uuid[];
v_src_owner text[] := '{}'::text[];
v_src_evidence text[] := '{}'::text[];
v_src_outcome text[] := '{}'::text[];
v_src_risk text[] := '{}'::text[];
v_requirements jsonb := '[]'::jsonb;
v_result jsonb;
v_eval_ids jsonb;
BEGIN
IF v_uid IS NULL OR p_workspace_id IS NULL THEN
RAISE EXCEPTION 'Authentication required'
USING ERRCODE = '42501';
END IF;

SELECT * INTO v_ws FROM public.workspaces WHERE id = p_workspace_id;
IF NOT FOUND THEN
RAISE EXCEPTION 'Decision not found'
USING ERRCODE = 'P0002';
END IF;

-- Personal workspaces are outside organization governance.
IF v_ws.organization_id IS NULL THEN
RETURN jsonb_build_object(
'policies_apply', false,
'reason_code', 'PERSONAL_WORKSPACE',
'evaluation_mode', CASE WHEN p_bound THEN 'bound' ELSE 'current' END,
'applied_policies', '[]'::jsonb,
'requirements', '[]'::jsonb,
'blockers', '[]'::jsonb,
'min_independent_approvers', 0,
'designated_authorities', '[]'::jsonb,
'all_satisfied', true
);
END IF;

-- Authorization: caller must be a member of the organization or of
-- the workspace being evaluated.
v_org_role := public.get_organization_role(v_ws.organization_id, v_uid);
v_ws_role := public.get_workspace_role(p_workspace_id, v_uid);
IF v_org_role IS NULL AND v_ws_role IS NULL THEN
RAISE EXCEPTION 'Not a member of this organization or workspace'
USING ERRCODE = '42501';
END IF;

-- Two evaluation modes:
--   current (p_bound = false): evaluate the currently active policy
--     definitions. Used for draft decisions and new submissions.
--   bound (p_bound = true): evaluate the immutable policy version
--     snapshots bound to an approval cycle, so ordinary
--     policy modifications or deactivations can never silently change
--     the requirements of a cycle that already started.
IF p_bound THEN
FOR v_policy IN
SELECT (v.snapshot->>'id')::uuid AS id,
v.snapshot->>'name' AS name,
(v.snapshot->>'version_number')::int AS version_number,
(v.snapshot->>'require_accountable_owner')::boolean AS require_accountable_owner,
(v.snapshot->>'require_supporting_evidence')::boolean AS require_supporting_evidence,
(v.snapshot->>'require_outcome_commitments')::boolean AS require_outcome_commitments,
(v.snapshot->>'require_risk_assessment')::boolean AS require_risk_assessment,
(v.snapshot->>'min_independent_approvers')::int AS min_independent_approvers,
coalesce((SELECT array_agg(elem::uuid) FROM pg_catalog.jsonb_array_elements_text(v.snapshot->'designated_authorities') elem), '{}'::uuid[]) AS designated_authorities,
(v.snapshot->>'financial_threshold')::numeric AS financial_threshold,
(v.snapshot->>'financial_currency') AS financial_currency,
(v.snapshot->>'risk_classification') AS risk_classification
FROM public.decision_policy_cycle_bindings b
JOIN public.decision_governance_policy_versions v
ON v.policy_id = b.policy_id
AND v.version_number = b.policy_version_number
WHERE b.workspace_id = p_workspace_id
AND b.approval_cycle = p_approval_cycle
ORDER BY v.snapshot->>'name'
LOOP
v_gate := public.decision_policy_input_check(p_workspace_id,v_policy.financial_threshold,v_policy.financial_currency,v_policy.risk_classification);
v_applies := COALESCE((v_gate->>'applies')::boolean,false);
v_gate_code := v_gate->>'blocker';
IF v_gate_code IS NOT NULL THEN
v_blockers := v_blockers || jsonb_build_object(
'code',v_gate_code,
'message',format('Policy "%s": %s',v_policy.name,
CASE v_gate_code
WHEN 'FINANCIAL_INFO_MISSING' THEN 'Record the financial commitment before evaluating this threshold.'
WHEN 'CURRENCY_MISMATCH' THEN 'The recorded commitment currencies do not match the policy currency. No automatic conversion is applied.'
WHEN 'FINANCIAL_DATA_UNRELIABLE' THEN 'Recorded financial values are incomplete or invalid.'
WHEN 'RISK_DATA_MISSING' THEN 'Record a risk assessment before evaluating this policy.'
ELSE 'Recorded risk data is empty, invalid or contains unrecognized severity.'
END));
END IF;

IF NOT v_applies THEN
-- A bound policy version must remain applicable for the whole
-- cycle. If its data no longer satisfies the threshold, the cycle
-- must be resubmitted rather than silently weakened.
v_blockers := v_blockers || jsonb_build_object(
'code', 'BOUND_POLICY_NOT_APPLICABLE',
'message', format(
'Bound policy "%s" no longer applies to this decision as its recorded data changed. Withdraw and resubmit the decision.',
v_policy.name));
CONTINUE;
END IF;

v_applied := v_applied || jsonb_build_object(
'policy_id', v_policy.id,
'name', v_policy.name,
'version_number', v_policy.version_number
);

IF v_policy.require_accountable_owner THEN
v_req_owner := true;
v_src_owner := v_src_owner || v_policy.name;
v_req_owner_sat := v_req_owner_sat AND EXISTS (
SELECT 1 FROM public.domain_owners d
WHERE d.workspace_id = p_workspace_id
AND d.category_key = v_ws.decision_category
AND d.owner_user_id IS NOT NULL
);
END IF;

IF v_policy.require_supporting_evidence THEN
v_req_evidence := true;
v_src_evidence := v_src_evidence || v_policy.name;
v_req_evidence_sat := v_req_evidence_sat AND EXISTS (
SELECT 1 FROM public.decision_evidence_files f
WHERE f.workspace_id = p_workspace_id
);
END IF;

IF v_policy.require_outcome_commitments THEN
v_req_outcome := true;
v_src_outcome := v_src_outcome || v_policy.name;
v_req_outcome_sat := v_req_outcome_sat AND EXISTS (
SELECT 1 FROM public.decision_outcome_plans o
WHERE o.workspace_id = p_workspace_id
);
END IF;

IF v_policy.require_risk_assessment THEN
v_req_risk := true;
v_src_risk := v_src_risk || v_policy.name;
v_req_risk_sat := v_req_risk_sat AND COALESCE((v_gate->>'risk_assessment_valid')::boolean,false);
END IF;

IF v_policy.min_independent_approvers > v_min_approvers THEN
v_min_approvers := v_policy.min_independent_approvers;
END IF;
v_authorities := (
SELECT pg_catalog.array_agg(DISTINCT a)
FROM (
SELECT unnest(v_authorities) AS a
UNION
SELECT unnest(v_policy.designated_authorities)
) u
);
IF v_authorities IS NULL THEN
v_authorities := '{}'::uuid[];
END IF;
END LOOP;

IF pg_catalog.jsonb_array_length(v_applied) = 0
AND pg_catalog.jsonb_array_length(v_blockers) = 0 THEN
RETURN jsonb_build_object(
'policies_apply', false,
'reason_code', 'NO_BOUND_POLICIES',
'evaluation_mode', 'bound',
'applied_policies', '[]'::jsonb,
'requirements', '[]'::jsonb,
'blockers', '[]'::jsonb,
'min_independent_approvers', 0,
'designated_authorities', '[]'::jsonb,
'all_satisfied', true
);
END IF;

ELSE
FOR v_policy IN
SELECT p.*
FROM public.decision_governance_policies p
WHERE p.organization_id = v_ws.organization_id
AND p.is_active
AND (
cardinality(p.applicable_categories) = 0
OR v_ws.decision_category = ANY (p.applicable_categories)
)
ORDER BY p.name
LOOP
v_gate := public.decision_policy_input_check(p_workspace_id,v_policy.financial_threshold,v_policy.financial_currency,v_policy.risk_classification);
v_applies := COALESCE((v_gate->>'applies')::boolean,false);
v_gate_code := v_gate->>'blocker';
IF v_gate_code IS NOT NULL THEN
v_blockers := v_blockers || jsonb_build_object(
'code',v_gate_code,
'message',format('Policy "%s": %s',v_policy.name,
CASE v_gate_code
WHEN 'FINANCIAL_INFO_MISSING' THEN 'Record the financial commitment before evaluating this threshold.'
WHEN 'CURRENCY_MISMATCH' THEN 'The recorded commitment currencies do not match the policy currency. No automatic conversion is applied.'
WHEN 'FINANCIAL_DATA_UNRELIABLE' THEN 'Recorded financial values are incomplete or invalid.'
WHEN 'RISK_DATA_MISSING' THEN 'Record a risk assessment before evaluating this policy.'
ELSE 'Recorded risk data is empty, invalid or contains unrecognized severity.'
END));
END IF;

IF NOT v_applies THEN
CONTINUE;
END IF;

v_applied := v_applied || jsonb_build_object(
'policy_id', v_policy.id,
'name', v_policy.name,
'version_number', v_policy.version_number
);

IF v_policy.require_accountable_owner THEN
v_req_owner := true;
v_src_owner := v_src_owner || v_policy.name;
v_req_owner_sat := v_req_owner_sat AND EXISTS (
SELECT 1 FROM public.domain_owners d
WHERE d.workspace_id = p_workspace_id
AND d.category_key = v_ws.decision_category
AND d.owner_user_id IS NOT NULL
);
END IF;

IF v_policy.require_supporting_evidence THEN
v_req_evidence := true;
v_src_evidence := v_src_evidence || v_policy.name;
v_req_evidence_sat := v_req_evidence_sat AND EXISTS (
SELECT 1 FROM public.decision_evidence_files f
WHERE f.workspace_id = p_workspace_id
);
END IF;

IF v_policy.require_outcome_commitments THEN
v_req_outcome := true;
v_src_outcome := v_src_outcome || v_policy.name;
v_req_outcome_sat := v_req_outcome_sat AND EXISTS (
SELECT 1 FROM public.decision_outcome_plans o
WHERE o.workspace_id = p_workspace_id
);
END IF;

IF v_policy.require_risk_assessment THEN
v_req_risk := true;
v_src_risk := v_src_risk || v_policy.name;
v_req_risk_sat := v_req_risk_sat AND COALESCE((v_gate->>'risk_assessment_valid')::boolean,false);
END IF;

IF v_policy.min_independent_approvers > v_min_approvers THEN
v_min_approvers := v_policy.min_independent_approvers;
END IF;
v_authorities := (
SELECT pg_catalog.array_agg(DISTINCT a)
FROM (
SELECT unnest(v_authorities) AS a
UNION
SELECT unnest(v_policy.designated_authorities)
) u
);
IF v_authorities IS NULL THEN
v_authorities := '{}'::uuid[];
END IF;
END LOOP;

IF pg_catalog.jsonb_array_length(v_applied) = 0 THEN
RETURN jsonb_build_object(
'policies_apply', pg_catalog.jsonb_array_length(v_blockers)>0,
'reason_code', CASE WHEN pg_catalog.jsonb_array_length(v_blockers)>0 THEN 'POLICY_INPUTS_UNRESOLVED' ELSE 'NO_APPLICABLE_POLICIES' END,
'evaluation_mode', 'current',
'applied_policies', '[]'::jsonb,
'requirements', '[]'::jsonb,
'blockers', v_blockers,
'min_independent_approvers', 0,
'designated_authorities', '[]'::jsonb,
'all_satisfied', pg_catalog.jsonb_array_length(v_blockers)=0
);
END IF;
END IF;

-- Merged (overlapping) requirements: a requirement appears once and
-- is satisfied only when every applicable policy requiring it is
-- satisfied. Stricter wins on approver counts and authorities.
IF v_req_owner THEN
v_requirements := v_requirements || jsonb_build_object(
'code', 'ACCOUNTABLE_OWNER',
'label', 'Accountable owner assigned for this decision category',
'satisfied', v_req_owner_sat,
'reason_code', CASE WHEN v_req_owner_sat THEN NULL ELSE 'ACCOUNTABLE_OWNER_MISSING' END,
'explanation', 'The decision category must have a recorded accountable owner before the decision can be submitted.',
'sources', to_jsonb(v_src_owner)
);
END IF;

IF v_req_evidence THEN
v_requirements := v_requirements || jsonb_build_object(
'code', 'SUPPORTING_EVIDENCE',
'label', 'Supporting evidence attached',
'satisfied', v_req_evidence_sat,
'reason_code', CASE WHEN v_req_evidence_sat THEN NULL ELSE 'EVIDENCE_MISSING' END,
'explanation', 'At least one supporting evidence file must be attached to the decision.',
'sources', to_jsonb(v_src_evidence)
);
END IF;

IF v_req_outcome THEN
v_requirements := v_requirements || jsonb_build_object(
'code', 'OUTCOME_COMMITMENTS',
'label', 'Outcome commitments recorded',
'satisfied', v_req_outcome_sat,
'reason_code', CASE WHEN v_req_outcome_sat THEN NULL ELSE 'OUTCOME_COMMITMENTS_MISSING' END,
'explanation', 'At least one outcome commitment (objective) must be recorded for the decision.',
'sources', to_jsonb(v_src_outcome)
);
END IF;

IF v_req_risk THEN
v_requirements := v_requirements || jsonb_build_object(
'code', 'RISK_ASSESSMENT',
'label', 'Risk assessment completed',
'satisfied', v_req_risk_sat,
'reason_code', CASE WHEN v_req_risk_sat THEN NULL ELSE 'RISK_ASSESSMENT_MISSING' END,
'explanation', 'A decision assessment with structured risk signals must exist for the decision.',
'sources', to_jsonb(v_src_risk)
);
END IF;

v_result := jsonb_build_object(
'workspace_id', p_workspace_id,
'approval_cycle', p_approval_cycle,
'evaluation_mode', CASE WHEN p_bound THEN 'bound' ELSE 'current' END,
'policies_apply', true,
'applied_policies', v_applied,
'requirements', v_requirements,
'blockers', v_blockers,
'min_independent_approvers', v_min_approvers,
'designated_authorities', to_jsonb(v_authorities),
'all_satisfied', pg_catalog.jsonb_array_length(v_blockers)=0
AND (v_req_owner_sat OR NOT v_req_owner)
AND (v_req_evidence_sat OR NOT v_req_evidence)
AND (v_req_outcome_sat OR NOT v_req_outcome)
AND (v_req_risk_sat OR NOT v_req_risk)
);

-- Trusted server-generated evaluation record (one row per applied
-- policy version; clients cannot fabricate these).
INSERT INTO public.decision_policy_evaluations
(workspace_id, approval_cycle, policy_id, policy_version_number, result, all_satisfied, evaluated_by)
SELECT p_workspace_id, p_approval_cycle,
(ap->>'policy_id')::uuid, (ap->>'version_number')::int, v_result,
(v_result->>'all_satisfied')::boolean, v_uid
FROM pg_catalog.jsonb_array_elements(v_applied) ap;

SELECT coalesce(jsonb_object_agg(policy_id, id), '{}'::jsonb) INTO v_eval_ids
FROM (
SELECT DISTINCT ON (policy_id) policy_id, id
FROM public.decision_policy_evaluations
WHERE workspace_id = p_workspace_id
AND approval_cycle IS NOT DISTINCT FROM p_approval_cycle
ORDER BY policy_id, created_at DESC, id DESC
) latest;

RETURN v_result || jsonb_build_object('evaluation_ids', v_eval_ids);
END;
$function$;
REVOKE ALL ON FUNCTION public.evaluate_decision_governance_policies(uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid,integer,boolean) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.enterprise_api_governance_preflight(p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE w public.workspaces%ROWTYPE; p record; checks jsonb:='[]'; blockers jsonb:='[]'; applied jsonb:='[]'; gate jsonb; gate_code text; min_approvers int:=0; claim_count int; f_count int;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT * INTO w FROM public.workspaces WHERE id=p_decision AND source='api' AND NOT coalesce(is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*) INTO claim_count FROM public.decision_claims WHERE workspace_id=w.id;
 SELECT count(*) INTO f_count FROM public.decision_evidence_files WHERE workspace_id=w.id;
 FOR p IN SELECT * FROM public.decision_governance_policies WHERE organization_id=w.organization_id AND is_active AND (cardinality(applicable_categories)=0 OR w.decision_category=ANY(applicable_categories)) ORDER BY id LOOP
  gate:=public.decision_policy_input_check(w.id,p.financial_threshold,p.financial_currency,p.risk_classification);
  gate_code:=gate->>'blocker';
  IF gate_code IS NOT NULL THEN
   blockers:=blockers||jsonb_build_object('policy_id',p.id,'code',CASE WHEN gate_code IN ('RISK_DATA_MISSING','RISK_DATA_UNRELIABLE') THEN 'RISK_DATA_MISSING_OR_UNRELIABLE' ELSE gate_code END,'input_code',gate_code);
   CONTINUE;
  END IF;
  IF NOT coalesce((gate->>'applies')::boolean,false) THEN CONTINUE; END IF;
  applied:=applied||jsonb_build_object('policy_id',p.id,'name',p.name,'version_number',p.version_number);
  checks:=checks||jsonb_build_object('policy_id',p.id,'accountable_owner',CASE WHEN p.require_accountable_owner THEN EXISTS(SELECT 1 FROM public.domain_owners WHERE workspace_id=w.id AND category_key=w.decision_category AND owner_user_id IS NOT NULL) ELSE NULL END,
   'supporting_evidence',CASE WHEN p.require_supporting_evidence THEN f_count>0 ELSE NULL END,
   'outcome_commitment',CASE WHEN p.require_outcome_commitments THEN EXISTS(SELECT 1 FROM public.decision_outcome_plans WHERE workspace_id=w.id) ELSE NULL END,
   'risk_assessment',CASE WHEN p.require_risk_assessment THEN coalesce((gate->>'risk_assessment_valid')::boolean,false) ELSE NULL END);
  min_approvers:=greatest(min_approvers,p.min_independent_approvers);
  IF cardinality(p.designated_authorities)>0 THEN blockers:=blockers||jsonb_build_object('policy_id',p.id,'code','DESIGNATED_AUTHORITY_REVIEW_REQUIRED'); END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'accountable_owner'='false') THEN blockers:=blockers||jsonb_build_object('code','ACCOUNTABLE_OWNER_MISSING'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'supporting_evidence'='false') THEN blockers:=blockers||jsonb_build_object('code','EVIDENCE_MISSING'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'outcome_commitment'='false') THEN blockers:=blockers||jsonb_build_object('code','OUTCOME_COMMITMENTS_MISSING'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'risk_assessment'='false') THEN blockers:=blockers||jsonb_build_object('code','RISK_ASSESSMENT_MISSING'); END IF;
 IF min_approvers>0 THEN blockers:=blockers||jsonb_build_object('code','INDEPENDENT_APPROVAL_REQUIRED'); END IF;
 RETURN jsonb_build_object('status',CASE WHEN jsonb_array_length(blockers)>0 THEN 'review_required' WHEN jsonb_array_length(applied)=0 THEN 'no_applicable_policy' ELSE 'preflight_complete' END,
 'evaluated_at',now(),'evaluation_mode','draft_current_policy_preflight','applied_policies',applied,'requirements',checks,'blockers',blockers,'min_independent_approvers',min_approvers,'recorded_claim_count',claim_count,'supporting_file_count',f_count,'authorization_status','not_evaluated','advisory_only',true);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_governance_preflight(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_governance_preflight(uuid) TO service_role;


COMMIT;
