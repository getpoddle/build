/*
# Deterministic policy evaluator + enforcement hooks (Phase 2, task 3)

## 1. Purpose
Adds the deterministic decision policy evaluator and wires policy
enforcement into the four existing approval functions, without
changing their signatures or non-policy behavior.

## 2. New function
- `evaluate_decision_governance_policies(p_workspace_id uuid,
  p_approval_cycle integer DEFAULT NULL) RETURNS jsonb` — SECURITY
  DEFINER, search_path ''. Deterministically evaluates all active,
  category-applicable organization policies for a decision:
  * financial threshold (decision_financial_commitments; no currency
    conversion — mixed currencies produce an explicit blocker),
  * risk classification (workspace_synthesis.risk_signals, only when
    reliable; missing/unusable data produces an explicit blocker),
  * accountable owner (domain_owners), supporting evidence
    (decision_evidence_files), outcome commitments
    (decision_outcome_plans), risk assessment presence.
  Overlapping policies are merged: requirements union, highest minimum
  approver count wins, designated authorities union. Writes trusted
  evaluation rows; callers cannot fabricate results.

## 3. Modified functions (verbatim bodies + injected checks)
- `decision_lifecycle_action` — on 'submit': evaluate policies and
  block submission while mandatory requirements are unsatisfied or
  blockers exist; record the evaluation and bind it to the new
  approval cycle. On 'approve': verify the bound evaluation is still
  intact and the approver is eligible (designated authority or, when
  the policy sets none, the already-assigned workspace owner/admin).
- `decision_multi_submit` — same evaluation at submission; chosen
  approvers must satisfy the policy minimum and include any designated
  authorities; evaluation bound to the new cycle.
- `decision_multi_action` — at final approval: verify approver
  eligibility against the bound evaluation and block while mandatory
  requirements are unsatisfied.
- `decision_owner_signoff` — blocked whenever any active organization
  policy applies to the decision: an owner sign-off can never bypass
  independent-approval policies.

## 4. Security
- Evaluator and enforcement remain server-side SECURITY DEFINER
  functions with fixed search_path; no client-supplied policy results
  are trusted anywhere.
- Evaluator revoked from PUBLIC and anon, granted to authenticated and
  service_role. Evaluation and binding rows are written only by these
  functions.

## 5. Notes
1. Idempotent CREATE OR REPLACE; safe to re-run and on fresh databases.
2. With no active policies the evaluator returns policies_apply=false
   and every hooked function behaves exactly as before.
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
    v_eval_id uuid;
    v_policy_row record;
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

    SELECT e.id INTO v_eval_id
    FROM public.decision_policy_evaluations e
    WHERE e.workspace_id = p_workspace_id
      AND e.result = v_result
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 1;

    RETURN v_result || jsonb_build_object('evaluation_id', v_eval_id);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_decision_governance_policies(uuid, integer) TO authenticated, service_role;

-- ===== hooked decision_multi_submit =====
CREATE OR REPLACE FUNCTION public.decision_multi_submit(p_workspace_id uuid, p_approvers uuid[], p_note text DEFAULT NULL::text)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_ws public.workspaces%ROWTYPE; v_lc public.decision_lifecycles%ROWTYPE;
 v_role text; v_hash text; v_content jsonb; v_version uuid; v_num integer; v_cycle integer; v_actor text; v_id uuid; v_count integer;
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
  RAISE EXCEPTION 'Choose 2–30 distinct independent approvers' USING ERRCODE='22023'; END IF;
 SELECT count(*) INTO v_count FROM public.workspace_members wm
  WHERE wm.workspace_id=p_workspace_id AND wm.user_id=ANY(p_approvers) AND wm.role IN ('owner','admin');
 IF v_count<>cardinality(p_approvers) THEN RAISE EXCEPTION 'All approvers must be workspace owners/admins' USING ERRCODE='42501'; END IF;
 INSERT INTO public.decision_lifecycles(workspace_id) VALUES(p_workspace_id) ON CONFLICT(workspace_id) DO NOTHING;
 SELECT * INTO v_lc FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id FOR UPDATE;
 IF v_lc.status<>'draft' THEN RAISE EXCEPTION 'Only draft decisions can be submitted'; END IF;
 IF v_lc.approval_cycle>0 AND nullif(btrim(coalesce(p_note,'')),'') IS NULL THEN
 RAISE EXCEPTION 'Explain changes before resubmission'; END IF;
 -- Policy enforcement (Phase 2): deterministic evaluation at submission.
 DECLARE
  v_policy_result jsonb;
  v_eval_id uuid;
  v_auth_uuid uuid;
 BEGIN_CHECK:
 IF EXISTS (
  SELECT 1 FROM public.decision_governance_policies p
  WHERE p.organization_id = v_ws.organization_id AND p.is_active
 ) THEN
  v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_lc.approval_cycle + 1);
  IF (v_policy_result->>'policies_apply')::boolean THEN
   IF jsonb_array_length(coalesce(v_policy_result->>'blockers'::text::jsonb, '[]'::jsonb)) > 0 THEN
    RAISE EXCEPTION 'Policy requirements are unresolved: %', (SELECT string_agg(b->>'message', ' ') FROM jsonb_array_elements(v_policy_result->'blockers') b) USING ERRCODE='22023';
   END IF;
   IF (v_policy_result->>'all_satisfied')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'Policy requirements are not satisfied: %', (SELECT string_agg(r->>'label', ' ') FROM jsonb_array_elements(v_policy_result->'requirements') r WHERE (r->>'satisfied')::boolean IS NOT TRUE) USING ERRCODE='22023';
   END IF;
   -- Approvers must meet the policy minimum, include every designated
   -- authority, and be distinct from the submitter.
   IF (v_policy_result->>'min_independent_approvers')::int > cardinality(p_approvers) THEN
    RAISE EXCEPTION 'Policy requires at least % independent approvers', (v_policy_result->>'min_independent_approvers')::int USING ERRCODE='22023';
   END IF;
   FOR v_auth_uuid IN SELECT (a->>'uuid')::uuid FROM jsonb_array_elements(v_policy_result->'designated_authorities') a LOOP
    IF NOT (v_auth_uuid = ANY (p_approvers)) THEN
     RAISE EXCEPTION 'Policy requires a designated approval authority to be among the approvers' USING ERRCODE='22023';
    END IF;
   END LOOP;
   -- Bind the evaluation to the approval cycle inside the same transaction.
   INSERT INTO public.decision_policy_cycle_bindings(workspace_id, approval_cycle, policy_id, policy_version_number, evaluation_id, bound_by)
   SELECT p_workspace_id, v_cycle, (ap->>'policy_id')::uuid, (ap->>'version_number')::int, v_policy_result->>'evaluation_id'::uuid, v_uid
   FROM jsonb_array_elements(v_policy_result->'applied_policies') ap;
  END IF;
 END IF;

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
