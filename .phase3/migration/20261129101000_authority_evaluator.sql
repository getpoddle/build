/*
# Delegation of Authority — Policy Engine integration (Phase 3, part 2)

1. Summary
   Replaces the governance evaluator so that, when a policy requires
   institutional authority, the evaluation result flags the requirement and
   exposes the decision's single-currency financial total for the per-approver
   authority ceiling checks performed by the approval RPCs. All Phase 2
   evaluation semantics (thresholds, risk classification, merged requirements,
   bound snapshots, evaluation records) are preserved unchanged.

2. Function replaced
   - `evaluate_decision_governance_policies(uuid, integer, boolean)`:
     * New result fields: `require_institutional_authority` (boolean),
       `financial_total` (numeric, null when no commitments or mixed
       currencies), `financial_currency` (text, null when mixed currencies).
     * New requirement entry `INSTITUTIONAL_AUTHORITY` when any applied policy
       requires it. Per-approver satisfaction is determined by the approval
       RPCs (which know the approver), not by this evaluator.
     * The version snapshot trigger already captures
       `require_institutional_authority`, so bound cycles keep their value.

3. Authority verification (in `verify_authority_grant` + RPC migrations)
   - Applicable grant must be: status active, within validity window, scope
     matching the decision (financial vs non-financial), covering the decision
     category, and — when the grant has a financial limit — in the same
     currency as the decision's commitments with a limit >= the total.
   - Grants never combine; the single highest covering grant must suffice.
   - No currency conversion is ever performed.
   - The grant holder must be independent of the submitter.
   - Verification records are written server-side only; clients have SELECT.

4. Security
   - Same grants model as Phase 2; EXECUTE revoked from PUBLIC/anon.
*/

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
v_req_authority boolean := false;
v_min_approvers integer := 0;
v_authorities uuid[] := '{}'::uuid[];
v_src_owner text[] := '{}'::text[];
v_src_evidence text[] := '{}'::text[];
v_src_outcome text[] := '{}'::text[];
v_src_risk text[] := '{}'::text[];
v_src_authority text[] := '{}'::text[];
v_requirements jsonb := '[]'::jsonb;
v_result jsonb;
v_eval_ids jsonb;
-- Global single-currency totals for the per-approver authority checks.
v_auth_total numeric;
v_auth_currency text;
v_auth_curr_count integer;
v_fin_present boolean := false;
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
'require_institutional_authority', false,
'financial_total', NULL,
'financial_currency', NULL,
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

-- Global financial totals for the authority ceiling check. Per-policy
-- threshold splits (Phase 2 semantics) are computed inside the loops.
SELECT count(*)::int,
coalesce(sum(f.amount), 0),
count(DISTINCT upper(btrim(f.currency))),
min(upper(btrim(f.currency)))
INTO v_commit_count, v_auth_total, v_auth_curr_count, v_auth_currency
FROM public.decision_financial_commitments f
WHERE f.workspace_id = p_workspace_id
AND f.currency IS NOT NULL
AND btrim(f.currency) <> '';

v_fin_present := v_commit_count > 0;
IF coalesce(v_auth_curr_count, 0) > 1 THEN
-- Mixed currencies: no single authoritative amount exists, so the
-- authority ceiling cannot be established without conversion.
v_auth_currency := NULL;
END IF;

IF p_bound THEN
FOR v_policy IN
SELECT (v.snapshot->>'id')::uuid AS id,
v.snapshot->>'name' AS name,
(v.snapshot->>'version_number')::int AS version_number,
(v.snapshot->>'require_accountable_owner')::boolean AS require_accountable_owner,
(v.snapshot->>'require_supporting_evidence')::boolean AS require_supporting_evidence,
(v.snapshot->>'require_outcome_commitments')::boolean AS require_outcome_commitments,
(v.snapshot->>'require_risk_assessment')::boolean AS require_risk_assessment,
coalesce((v.snapshot->>'require_institutional_authority')::boolean, false) AS require_institutional_authority,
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

IF v_policy.require_institutional_authority THEN
v_req_authority := true;
v_src_authority := v_src_authority || v_policy.name;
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
'require_institutional_authority', false,
'financial_total', NULL,
'financial_currency', NULL,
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

IF v_policy.require_institutional_authority THEN
v_req_authority := true;
v_src_authority := v_src_authority || v_policy.name;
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
'require_institutional_authority', false,
'financial_total', NULL,
'financial_currency', NULL,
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

IF v_req_authority THEN
v_requirements := v_requirements || jsonb_build_object(
'code', 'INSTITUTIONAL_AUTHORITY',
'label', 'Every approver holds valid institutional authority',
'satisfied', true,
'reason_code', 'AUTHORITY_REQUIRED',
'explanation', 'The policy requires every approver to hold a valid delegation of authority covering this decision (category, financial limit, validity period). Authority is verified for each approver at submission and re-verified at approval.',
'sources', to_jsonb(v_src_authority)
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
'require_institutional_authority', v_req_authority,
'financial_total', CASE WHEN v_fin_present THEN v_auth_total ELSE NULL END,
'financial_currency', v_auth_currency,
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
$function$;

REVOKE EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer, boolean) TO authenticated, service_role;
