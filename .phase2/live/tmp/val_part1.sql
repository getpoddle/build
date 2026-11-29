BEGIN;
DROP FUNCTION IF EXISTS public.evaluate_decision_governance_policies(uuid, integer);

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
v_commit_count integer;
v_fin_total numeric;
v_fin_other numeric;
v_syn public.workspace_synthesis%ROWTYPE;
v_max_sev integer;
v_unknown_sev bigint;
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
--     snapshots bound to an in-flight approval cycle, so ordinary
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
v_applies := true;

IF v_policy.financial_threshold IS NOT NULL AND v_applies THEN
SELECT count(*)::int,
coalesce(sum(CASE WHEN upper(btrim(f.currency)) = upper(btrim(v_policy.financial_currency)) THEN f.amount END), 0),
coalesce(sum(CASE WHEN upper(btrim(f.currency)) <> upper(btrim(v_policy.financial_currency)) THEN f.amount END), 0)
INTO v_commit_count, v_fin_total, v_fin_other
FROM public.decision_financial_commitments f
WHERE f.workspace_id = p_workspace_id;

IF v_commit_count = 0 THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'FINANCIAL_INFO_MISSING',
'message', format(
'Policy "%s" sets a financial threshold but this decision has no recorded financial commitments, so the threshold cannot be evaluated. Record the financial commitment or adjust the policy.',
v_policy.name));
v_applies := false;
ELSIF v_fin_other > 0 THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'CURRENCY_MISMATCH',
'message', format(
'Policy "%s" evaluates commitments in %s, but this decision also has commitments in other currencies. Currencies are never converted automatically, so the threshold cannot be evaluated reliably.',
v_policy.name, v_policy.financial_currency));
v_applies := false;
ELSE
v_applies := v_fin_total >= v_policy.financial_threshold;
END IF;
END IF;

IF v_policy.risk_classification IS NOT NULL AND v_applies THEN
SELECT * INTO v_syn
FROM public.workspace_synthesis ws
WHERE ws.workspace_id = p_workspace_id
ORDER BY ws.generated_at DESC NULLS LAST, ws.id DESC
LIMIT 1;

IF NOT FOUND THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'RISK_DATA_MISSING',
'message', format(
'Policy "%s" applies to decisions classified as "%s" risk, but no decision assessment exists yet, so the risk classification cannot be determined.',
v_policy.name, v_policy.risk_classification));
v_applies := false;
ELSIF v_syn.risk_signals IS NULL
OR pg_catalog.jsonb_typeof(v_syn.risk_signals) <> 'array' THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'RISK_DATA_UNRELIABLE',
'message', format(
'Policy "%s" applies to decisions classified as "%s" risk, but the recorded risk data is not in a usable form, so the risk classification cannot be determined reliably.',
v_policy.name, v_policy.risk_classification));
v_applies := false;
ELSE
SELECT max(CASE r.item->>'severity'
WHEN 'low' THEN 1 WHEN 'medium' THEN 2
WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END),
count(*) FILTER (
WHERE coalesce(r.item->>'severity', '') NOT IN ('low','medium','high','critical'))
INTO v_max_sev, v_unknown_sev
FROM pg_catalog.jsonb_array_elements(v_syn.risk_signals) AS r(item);

IF v_unknown_sev > 0 THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'RISK_DATA_UNRELIABLE',
'message', format(
'Policy "%s" applies to decisions classified as "%s" risk, but some recorded risk signals have an unrecognized severity, so the risk classification cannot be determined reliably.',
v_policy.name, v_policy.risk_classification));
v_applies := false;
ELSE
v_applies := v_max_sev >= CASE v_policy.risk_classification
WHEN 'low' THEN 1 WHEN 'medium' THEN 2
WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END;
END IF;
END IF;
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
SELECT * INTO v_syn
FROM public.workspace_synthesis ws
WHERE ws.workspace_id = p_workspace_id
ORDER BY ws.generated_at DESC NULLS LAST, ws.id DESC
LIMIT 1;
v_req_risk_sat := v_req_risk_sat AND FOUND
AND v_syn.risk_signals IS NOT NULL
AND pg_catalog.jsonb_typeof(v_syn.risk_signals) = 'array';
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
v_applies := true;

IF v_policy.financial_threshold IS NOT NULL AND v_applies THEN
SELECT count(*)::int,
coalesce(sum(CASE WHEN upper(btrim(f.currency)) = upper(btrim(v_policy.financial_currency)) THEN f.amount END), 0),
coalesce(sum(CASE WHEN upper(btrim(f.currency)) <> upper(btrim(v_policy.financial_currency)) THEN f.amount END), 0)
INTO v_commit_count, v_fin_total, v_fin_other
FROM public.decision_financial_commitments f
WHERE f.workspace_id = p_workspace_id;

IF v_commit_count = 0 THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'FINANCIAL_INFO_MISSING',
'message', format(
'Policy "%s" sets a financial threshold but this decision has no recorded financial commitments, so the threshold cannot be evaluated. Record the financial commitment or adjust the policy.',
v_policy.name));
v_applies := false;
ELSIF v_fin_other > 0 THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'CURRENCY_MISMATCH',
'message', format(
'Policy "%s" evaluates commitments in %s, but this decision also has commitments in other currencies. Currencies are never converted automatically, so the threshold cannot be evaluated reliably.',
v_policy.name, v_policy.financial_currency));
v_applies := false;
ELSE
v_applies := v_fin_total >= v_policy.financial_threshold;
END IF;
END IF;

IF v_policy.risk_classification IS NOT NULL AND v_applies THEN
SELECT * INTO v_syn
FROM public.workspace_synthesis ws
WHERE ws.workspace_id = p_workspace_id
ORDER BY ws.generated_at DESC NULLS LAST, ws.id DESC
LIMIT 1;

IF NOT FOUND THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'RISK_DATA_MISSING',
'message', format(
'Policy "%s" applies to decisions classified as "%s" risk, but no decision assessment exists yet, so the risk classification cannot be determined.',
v_policy.name, v_policy.risk_classification));
v_applies := false;
ELSIF v_syn.risk_signals IS NULL
OR pg_catalog.jsonb_typeof(v_syn.risk_signals) <> 'array' THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'RISK_DATA_UNRELIABLE',
'message', format(
'Policy "%s" applies to decisions classified as "%s" risk, but the recorded risk data is not in a usable form, so the risk classification cannot be determined reliably.',
v_policy.name, v_policy.risk_classification));
v_applies := false;
ELSE
SELECT max(CASE r.item->>'severity'
WHEN 'low' THEN 1 WHEN 'medium' THEN 2
WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END),
count(*) FILTER (
WHERE coalesce(r.item->>'severity', '') NOT IN ('low','medium','high','critical'))
INTO v_max_sev, v_unknown_sev
FROM pg_catalog.jsonb_array_elements(v_syn.risk_signals) AS r(item);

IF v_unknown_sev > 0 THEN
v_blockers := v_blockers || jsonb_build_object(
'code', 'RISK_DATA_UNRELIABLE',
'message', format(
'Policy "%s" applies to decisions classified as "%s" risk, but some recorded risk signals have an unrecognized severity, so the risk classification cannot be determined reliably.',
v_policy.name, v_policy.risk_classification));
v_applies := false;
ELSE
v_applies := v_max_sev >= CASE v_policy.risk_classification
WHEN 'low' THEN 1 WHEN 'medium' THEN 2
WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END;
END IF;
END IF;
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
SELECT * INTO v_syn
FROM public.workspace_synthesis ws
WHERE ws.workspace_id = p_workspace_id
ORDER BY ws.generated_at DESC NULLS LAST, ws.id DESC
LIMIT 1;
v_req_risk_sat := v_req_risk_sat AND FOUND
AND v_syn.risk_signals IS NOT NULL
AND pg_catalog.jsonb_typeof(v_syn.risk_signals) = 'array';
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
'policies_apply', false,
'reason_code', 'NO_APPLICABLE_POLICIES',
'evaluation_mode', 'current',
'applied_policies', '[]'::jsonb,
'requirements', '[]'::jsonb,
'blockers', v_blockers,
'min_independent_approvers', 0,
'designated_authorities', '[]'::jsonb,
'all_satisfied', true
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
'all_satisfied', (v_req_owner_sat OR NOT v_req_owner)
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
$function$

REVOKE EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.decision_multi_submit(p_workspace_id uuid, p_approvers uuid[], p_note text DEFAULT NULL::text)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_ws public.workspaces%ROWTYPE; v_lc public.decision_lifecycles%ROWTYPE;
v_role text; v_hash text; v_content jsonb; v_version uuid; v_num integer; v_cycle integer; v_actor text; v_id uuid; v_count integer; v_policy_result jsonb; v_auth_uuid uuid;
v_authority_count integer; v_missing_authorities integer;
BEGIN
IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='28000'; END IF;
SELECT * INTO v_ws FROM public.workspaces WHERE id=p_workspace_id FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Decision not found'; END IF;
v_role:=public.get_workspace_role(p_workspace_id,v_uid);
IF v_role IS NULL THEN RAISE EXCEPTION 'Not a workspace member' USING ERRCODE='42501'; END IF;
IF (v_role IN ('owner','admin') OR v_uid=v_ws.owner_id OR v_uid=v_ws.decision_owner_override_user_id
OR EXISTS(SELECT 1 FROM public.domain_owners d WHERE d.workspace_id=p_workspace_id AND d.category_key=v_ws.decision_category
AND v_uid IN(d.owner_user_id,d.backup_owner_user_id))) IS NOT TRUE THEN
RAISE EXCEPTION 'Only the decision owner can submit' USING ERRCODE='42501'; END IF;
IF p_approvers IS NULL OR cardinality(p_approvers)<2 OR cardinality(p_approvers)>30
OR array_position(p_approvers,NULL) IS NOT NULL OR v_uid=ANY(p_approvers)
OR (SELECT count(DISTINCT x) FROM unnest(p_approvers) x)<>cardinality(p_approvers) THEN
RAISE EXCEPTION 'Choose 2â30 distinct independent approvers' USING ERRCODE='22023'; END IF;
SELECT count(*) INTO v_count FROM public.workspace_members wm
WHERE wm.workspace_id=p_workspace_id AND wm.user_id=ANY(p_approvers) AND wm.role IN ('owner','admin');
IF v_count<>cardinality(p_approvers) THEN RAISE EXCEPTION 'All approvers must be workspace owners/admins' USING ERRCODE='42501'; END IF;
INSERT INTO public.decision_lifecycles(workspace_id) VALUES(p_workspace_id) ON CONFLICT(workspace_id) DO NOTHING;
SELECT * INTO v_lc FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id FOR UPDATE;
IF v_lc.status<>'draft' THEN RAISE EXCEPTION 'Only draft decisions can be submitted'; END IF;
IF v_lc.approval_cycle>0 AND nullif(btrim(coalesce(p_note,'')),'') IS NULL THEN
RAISE EXCEPTION 'Explain changes before resubmission'; END IF;
IF EXISTS(SELECT 1 FROM public.decision_multi_approvals WHERE workspace_id=p_workspace_id AND outcome='pending') THEN
RAISE EXCEPTION 'An approval cycle is already active'; END IF;
v_content := public.decision_material_content(p_workspace_id);
v_hash := pg_catalog.encode(
pg_catalog.sha256(
pg_catalog.convert_to(v_content::text, 'UTF8')
),
'hex'
);
SELECT coalesce(max(version_number),0)+1 INTO v_num FROM public.decision_versions WHERE workspace_id=p_workspace_id;
INSERT INTO public.decision_versions(workspace_id,version_number,content_hash,content,created_by)
VALUES(p_workspace_id,v_num,v_hash,v_content,v_uid) RETURNING id INTO v_version;
v_cycle:=v_lc.approval_cycle+1;
-- Policy enforcement (Phase 2): deterministic evaluation of the
-- currently active policies at submission. The resulting policy
-- versions are bound to this cycle and reused for its whole life.
IF v_ws.organization_id IS NOT NULL
AND EXISTS (SELECT 1 FROM public.decision_governance_policies p
WHERE p.organization_id = v_ws.organization_id AND p.is_active) THEN
v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_cycle, false);
IF (v_policy_result->>'policies_apply')::boolean THEN
IF jsonb_array_length(coalesce(v_policy_result->'blockers', '[]'::jsonb)) > 0 THEN
RAISE EXCEPTION 'Policy requirements are unresolved: %', (
SELECT string_agg(b->>'message', ' ') FROM jsonb_array_elements(v_policy_result->'blockers') b
) USING ERRCODE='22023';
END IF;
IF (v_policy_result->>'all_satisfied')::boolean IS NOT TRUE THEN
RAISE EXCEPTION 'Policy requirements are not satisfied: %', (
SELECT string_agg(r->>'label', ' ') FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE (r->>'satisfied')::boolean IS NOT TRUE
) USING ERRCODE='22023';
END IF;
IF (v_policy_result->>'min_independent_approvers')::int > cardinality(p_approvers) THEN
RAISE EXCEPTION 'Policy requires at least % independent approvers. Use the multi-approver workflow with more approvers.',
(v_policy_result->>'min_independent_approvers')::int USING ERRCODE='22023';
END IF;
-- Designated authorities are mandatory participants, not an
-- exclusive approver set: every authority must be selected, and
-- additional eligible approvers are allowed.
SELECT count(*) INTO v_authority_count
FROM pg_catalog.jsonb_array_elements_text(v_policy_result->'designated_authorities') a;
v_missing_authorities := 0;
FOR v_auth_uuid IN SELECT a::uuid FROM pg_catalog.jsonb_array_elements_text(v_policy_result->'designated_authorities') a LOOP
IF NOT (v_auth_uuid = ANY (p_approvers)) THEN
v_missing_authorities := v_missing_authorities + 1;
END IF;
END LOOP;
IF v_missing_authorities > 0 THEN
RAISE EXCEPTION 'Policy requires every designated approval authority to be selected as an approver (% of % missing)',
v_missing_authorities, v_authority_count USING ERRCODE='22023';
END IF;
INSERT INTO public.decision_policy_cycle_bindings(workspace_id, approval_cycle, policy_id, policy_version_number, evaluation_id, bound_by)
SELECT p_workspace_id, v_cycle, (ap->>'policy_id')::uuid, (ap->>'version_number')::int, e.evaluation_id, v_uid
FROM pg_catalog.jsonb_array_elements(v_policy_result->'applied_policies') ap
JOIN LATERAL (
SELECT id AS evaluation_id
FROM public.decision_policy_evaluations ev
WHERE ev.workspace_id = p_workspace_id
AND ev.approval_cycle IS NOT DISTINCT FROM v_cycle
AND ev.policy_id = (ap->>'policy_id')::uuid
AND ev.policy_version_number = (ap->>'version_number')::int
ORDER BY ev.created_at DESC, ev.id DESC
LIMIT 1
) e ON true;
END IF;
END IF;

SELECT full_name INTO v_actor FROM public.profiles WHERE id=v_uid;
INSERT INTO public.decision_multi_approvals(workspace_id,version_id,approval_cycle,approver_user_id,submitted_by,approver_name,approver_role)
SELECT p_workspace_id,v_version,v_cycle,wm.user_id,v_uid,pr.full_name,wm.role
FROM public.workspace_members wm LEFT JOIN public.profiles pr ON pr.id=wm.user_id
WHERE wm.workspace_id=p_workspace_id AND wm.user_id=ANY(p_approvers);
UPDATE public.decision_lifecycles SET status='under_review',approver_user_id=NULL,submitted_by=v_uid,submitted_at=now(),
approval_cycle=v_cycle,current_version_id=v_version,bound_content_hash=v_hash,decided_by=NULL,decided_at=NULL,
decision_note=NULL,updated_at=now() WHERE workspace_id=p_workspace_id;
INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
VALUES(p_workspace_id,'approval_submitted','user',v_uid::text,
jsonb_build_object('approval_method','multi','approval_cycle',v_cycle,'version_id',v_version,'approver_ids',p_approvers));
-- Notify each assigned approver using the existing notification mechanism.
INSERT INTO public.notifications(user_id,type,title,content,related_id,related_type,actor_id)
SELECT wm.user_id, 'approval_requested', 'Approval requested',
'"' || coalesce(nullif(btrim(v_ws.name),''),'Decision') || '" needs your approval.',
p_workspace_id, 'decision', v_uid
FROM public.workspace_members wm
WHERE wm.workspace_id=p_workspace_id AND wm.user_id=ANY(p_approvers)
ON CONFLICT (user_id,type,related_id) WHERE is_read=false AND related_type='decision'
DO UPDATE SET title=EXCLUDED.title,content=EXCLUDED.content,actor_id=EXCLUDED.actor_id,created_at=now();
SELECT * INTO v_lc FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id;
RETURN v_lc;
END $function$

CREATE OR REPLACE FUNCTION public.decision_multi_action(p_workspace_id uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_ws public.workspaces%ROWTYPE; v_lc public.decision_lifecycles%ROWTYPE;
v_req public.decision_multi_approvals%ROWTYPE; v_role text; v_actor text; v_outcome text; v_remaining integer; v_policy_result jsonb; v_bindings integer;
v_auth_uuid uuid; v_approved_count integer;
BEGIN
IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='28000'; END IF;
SELECT * INTO v_ws FROM public.workspaces WHERE id=p_workspace_id FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Decision not found'; END IF;
v_role:=public.get_workspace_role(p_workspace_id,v_uid);
IF v_role IS NULL THEN RAISE EXCEPTION 'Not a member' USING ERRCODE='42501'; END IF;
SELECT * INTO v_lc FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id FOR UPDATE;
IF v_lc.status<>'under_review' OR v_lc.approver_user_id IS NOT NULL THEN RAISE EXCEPTION 'No active multi-approval cycle'; END IF;
IF NOT EXISTS(SELECT 1 FROM public.decision_multi_approvals WHERE workspace_id=p_workspace_id AND approval_cycle=v_lc.approval_cycle) THEN
RAISE EXCEPTION 'Multi-approval cycle not found'; END IF;
IF public.decision_material_hash(p_workspace_id) IS DISTINCT FROM v_lc.bound_content_hash THEN
RAISE EXCEPTION 'Decision changed since submission. Withdraw and resubmit the new version.'; END IF;
SELECT full_name INTO v_actor FROM public.profiles WHERE id=v_uid;
IF p_action='withdraw' THEN
IF (v_role IN ('owner','admin') OR v_uid=v_ws.owner_id OR v_uid=v_ws.decision_owner_override_user_id
OR EXISTS(SELECT 1 FROM public.domain_owners d WHERE d.workspace_id=p_workspace_id AND d.category_key=v_ws.decision_category AND v_uid IN(d.owner_user_id,d.backup_owner_user_id))) IS NOT TRUE THEN
RAISE EXCEPTION 'Only decision owners may withdraw' USING ERRCODE='42501'; END IF;
PERFORM set_config('poddle.multi_approval_write','allowed',true);
UPDATE public.decision_multi_approvals SET outcome='withdrawn',decided_at=now(),decided_by=v_uid,decided_by_name=v_actor,
decided_by_role=v_role,note=p_note WHERE workspace_id=p_workspace_id AND approval_cycle=v_lc.approval_cycle AND outcome='pending';
UPDATE public.decision_lifecycles SET status='draft',decision_note=p_note,updated_at=now() WHERE workspace_id=p_workspace_id;
ELSE
IF p_action NOT IN ('approve','reject','request_changes') THEN RAISE EXCEPTION 'Invalid action'; END IF;
IF v_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Approver must retain owner/admin access' USING ERRCODE='42501'; END IF;
SELECT * INTO v_req FROM public.decision_multi_approvals WHERE workspace_id=p_workspace_id AND approval_cycle=v_lc.approval_cycle
AND approver_user_id=v_uid AND outcome='pending' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'No pending approval assigned to you' USING ERRCODE='42501'; END IF;
-- Policy enforcement (Phase 2): re-verify the decision against the
-- policy version snapshots bound to this cycle. Ordinary policy
-- modifications or deactivations never change an in-flight cycle.
IF p_action = 'approve' THEN
SELECT count(*) INTO v_bindings
FROM public.decision_policy_cycle_bindings b
WHERE b.workspace_id = p_workspace_id AND b.approval_cycle = v_lc.approval_cycle;
IF v_bindings > 0 THEN
v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_lc.approval_cycle, true);
IF (v_policy_result->>'policies_apply')::boolean THEN
IF jsonb_array_length(coalesce(v_policy_result->'blockers', '[]'::jsonb)) > 0 THEN
RAISE EXCEPTION 'Policy requirements are unresolved: %', (
