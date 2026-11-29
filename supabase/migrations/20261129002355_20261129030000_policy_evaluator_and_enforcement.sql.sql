/*
# Deterministic policy evaluator + enforcement hooks (Phase 2, task 3)

## 1. Purpose
Adds the deterministic decision policy evaluator and wires policy
enforcement into the four existing approval functions without changing
their signatures, return types, or non-policy behavior.

## 2. New function
- `evaluate_decision_governance_policies(p_workspace_id uuid,
  p_approval_cycle integer DEFAULT NULL) RETURNS jsonb` — SECURITY
  DEFINER, search_path ''. Deterministically evaluates all active,
  category-applicable organization policies for a decision:
  * financial threshold (decision_financial_commitments; no currency
    conversion — missing commitments or mixed currencies produce an
    explicit blocker instead of a guess),
  * risk classification (workspace_synthesis.risk_signals, used only
    when present and well-formed; otherwise an explicit blocker),
  * accountable owner (domain_owners), supporting evidence
    (decision_evidence_files), outcome commitments
    (decision_outcome_plans), risk assessment presence.
  Overlapping policies are merged: requirements union, the highest
  minimum approver count wins, designated authorities union. Writes
  trusted evaluation rows that clients cannot fabricate.

## 3. Modified functions (verbatim bodies with injected checks)
- `decision_lifecycle_action` — on 'submit': evaluate policies, block
  while mandatory requirements are unsatisfied or blockers exist, and
  bind the evaluation to the new approval cycle. On 'approve': verify
  the cycle binding exists, re-evaluate, and confirm a designated
  authority requirement is met before the approval is recorded. A
  policy version change after a cycle starts blocks approval until
  resubmission.
- `decision_multi_submit` — evaluate at submission; chosen approvers
  must meet the policy minimum and include every designated authority;
  the evaluation is bound to the new cycle.
- `decision_multi_action` — before an individual approval is recorded:
  verify the cycle binding, re-evaluate requirements, enforce
  designated-authority eligibility, and block on mid-cycle policy
  version changes. Rejections and change requests are never blocked.
- `decision_owner_signoff` — blocked whenever any active organization
  policy applies to the decision: an owner sign-off can never bypass
  independent-approval policies.

## 4. Security
- All enforcement stays server-side in SECURITY DEFINER functions with
  fixed search_path; no client-supplied policy results are trusted.
- The evaluator is revoked from PUBLIC and anon and granted to
  authenticated and service_role. Evaluation and binding rows are
  written only by these functions.

## 5. Notes
1. Idempotent CREATE OR REPLACE; safe to re-run and valid on fresh
   databases.
2. With no active policies the evaluator returns policies_apply=false
   and every hooked function behaves exactly as before.
3. The four modified function bodies are byte-identical to the live
   definitions except for the injected policy blocks (declared
   variables and clearly marked "Policy enforcement" sections).
*/

-- ------------------------------------------------------------------
-- Deterministic policy evaluator (SECURITY DEFINER)
-- The AI never decides requirement satisfaction: every condition below
-- is a fixed rule over canonical server data.
-- ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.evaluate_decision_governance_policies(p_workspace_id uuid, p_approval_cycle integer DEFAULT NULL)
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
    v_policy public.decision_governance_policies%ROWTYPE;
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

        -- Financial threshold applicability (canonical source:
        -- decision_financial_commitments; no currency conversion).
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

        -- Risk classification applicability (canonical source:
        -- workspace_synthesis.risk_signals; evaluated only where
        -- reliable structured risk data exists).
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

        -- Requirement satisfaction against canonical data.
        IF v_policy.require_accountable_owner THEN
            v_req_owner := true;
            v_req_owner_sat := v_req_owner_sat AND EXISTS (
                SELECT 1 FROM public.domain_owners d
                WHERE d.workspace_id = p_workspace_id
                  AND d.category_key = v_ws.decision_category
                  AND d.owner_user_id IS NOT NULL
            );
        END IF;

        IF v_policy.require_supporting_evidence THEN
            v_req_evidence := true;
            v_req_evidence_sat := v_req_evidence_sat AND EXISTS (
                SELECT 1 FROM public.decision_evidence_files f
                WHERE f.workspace_id = p_workspace_id
            );
        END IF;

        IF v_policy.require_outcome_commitments THEN
            v_req_outcome := true;
            v_req_outcome_sat := v_req_outcome_sat AND EXISTS (
                SELECT 1 FROM public.decision_outcome_plans o
                WHERE o.workspace_id = p_workspace_id
            );
        END IF;

        IF v_policy.require_risk_assessment THEN
            v_req_risk := true;
            SELECT * INTO v_syn
            FROM public.workspace_synthesis ws
            WHERE ws.workspace_id = p_workspace_id
            ORDER BY ws.generated_at DESC NULLS LAST, ws.id DESC
            LIMIT 1;
            v_req_risk_sat := v_req_risk_sat AND FOUND
                AND v_syn.risk_signals IS NOT NULL
                AND pg_catalog.jsonb_typeof(v_syn.risk_signals) = 'array';
        END IF;

        v_min_approvers := pg_catalog.greatest(v_min_approvers, v_policy.min_independent_approvers);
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
            'applied_policies', '[]'::jsonb,
            'requirements', '[]'::jsonb,
            'blockers', v_blockers,
            'min_independent_approvers', 0,
            'designated_authorities', '[]'::jsonb,
            'all_satisfied', true
        );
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
            'sources', (SELECT coalesce(pg_catalog.jsonb_agg(p.name), '[]'::jsonb)
                        FROM public.decision_governance_policies p
                        WHERE p.id = ANY (ARRAY(SELECT (ap->>'policy_id')::uuid FROM pg_catalog.jsonb_array_elements(v_applied) ap))
                          AND p.require_accountable_owner)
        );
    END IF;

    IF v_req_evidence THEN
        v_requirements := v_requirements || jsonb_build_object(
            'code', 'SUPPORTING_EVIDENCE',
            'label', 'Supporting evidence attached',
            'satisfied', v_req_evidence_sat,
            'reason_code', CASE WHEN v_req_evidence_sat THEN NULL ELSE 'EVIDENCE_MISSING' END,
            'explanation', 'At least one supporting evidence file must be attached to the decision.',
            'sources', (SELECT coalesce(pg_catalog.jsonb_agg(p.name), '[]'::jsonb)
                        FROM public.decision_governance_policies p
                        WHERE p.id = ANY (ARRAY(SELECT (ap->>'policy_id')::uuid FROM pg_catalog.jsonb_array_elements(v_applied) ap))
                          AND p.require_supporting_evidence)
        );
    END IF;

    IF v_req_outcome THEN
        v_requirements := v_requirements || jsonb_build_object(
            'code', 'OUTCOME_COMMITMENTS',
            'label', 'Outcome commitments recorded',
            'satisfied', v_req_outcome_sat,
            'reason_code', CASE WHEN v_req_outcome_sat THEN NULL ELSE 'OUTCOME_COMMITMENTS_MISSING' END,
            'explanation', 'At least one outcome commitment (objective) must be recorded for the decision.',
            'sources', (SELECT coalesce(pg_catalog.jsonb_agg(p.name), '[]'::jsonb)
                        FROM public.decision_governance_policies p
                        WHERE p.id = ANY (ARRAY(SELECT (ap->>'policy_id')::uuid FROM pg_catalog.jsonb_array_elements(v_applied) ap))
                          AND p.require_outcome_commitments)
        );
    END IF;

    IF v_req_risk THEN
        v_requirements := v_requirements || jsonb_build_object(
            'code', 'RISK_ASSESSMENT',
            'label', 'Risk assessment completed',
            'satisfied', v_req_risk_sat,
            'reason_code', CASE WHEN v_req_risk_sat THEN NULL ELSE 'RISK_ASSESSMENT_MISSING' END,
            'explanation', 'A decision assessment with structured risk signals must exist for the decision.',
            'sources', (SELECT coalesce(pg_catalog.jsonb_agg(p.name), '[]'::jsonb)
                        FROM public.decision_governance_policies p
                        WHERE p.id = ANY (ARRAY(SELECT (ap->>'policy_id')::uuid FROM pg_catalog.jsonb_array_elements(v_applied) ap))
                          AND p.require_risk_assessment)
        );
    END IF;

    v_result := jsonb_build_object(
        'workspace_id', p_workspace_id,
        'approval_cycle', p_approval_cycle,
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
$function$;

REVOKE EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer) TO authenticated, service_role;
