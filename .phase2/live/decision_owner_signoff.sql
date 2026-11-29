CREATE OR REPLACE FUNCTION public.decision_owner_signoff(p_workspace_id uuid, p_note text)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_ws public.workspaces%ROWTYPE;
v_lc public.decision_lifecycles%ROWTYPE;
v_role text;
v_actor_name text;
v_note text;
v_hash text;
v_content jsonb;
v_version_id uuid;
v_version_number integer;
v_new_cycle integer;
v_policy_result jsonb;
v_authority_count integer;
v_req_owner boolean;
v_req_evidence boolean;
v_req_outcome boolean;
v_req_risk boolean;
v_has_blockers boolean;
v_independent_required boolean;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'Sign in required'
USING ERRCODE = '28000';
END IF;

v_note := NULLIF(btrim(COALESCE(p_note, '')), '');

IF v_note IS NULL THEN
RAISE EXCEPTION 'A reason for Owner Sign-off is required'
USING ERRCODE = '22023';
END IF;

SELECT * INTO v_ws
FROM public.workspaces
WHERE id = p_workspace_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION 'Decision not found';
END IF;

SELECT role INTO v_role
FROM public.workspace_members
WHERE workspace_id = p_workspace_id
AND user_id = v_uid;

IF v_role IS DISTINCT FROM 'owner' THEN
RAISE EXCEPTION 'Only a workspace owner can record Owner Sign-off'
USING ERRCODE = '42501';
END IF;

IF EXISTS (
SELECT 1
FROM public.workspace_members
WHERE workspace_id = p_workspace_id
AND user_id <> v_uid
AND role IN ('owner', 'admin')
) THEN
RAISE EXCEPTION 'An independent approver is available. Use the independent approval workflow.'
USING ERRCODE = '42501';
END IF;

IF EXISTS (
SELECT 1
FROM public.organizations
WHERE id = v_ws.organization_id
AND require_approval_for_commit = true
) THEN
RAISE EXCEPTION 'Organization policy requires independent approval'
USING ERRCODE = '42501';
END IF;


INSERT INTO public.decision_lifecycles (workspace_id)
VALUES (p_workspace_id)
ON CONFLICT (workspace_id) DO NOTHING;

SELECT * INTO v_lc
FROM public.decision_lifecycles
WHERE workspace_id = p_workspace_id
FOR UPDATE;

IF v_lc.status IS DISTINCT FROM 'draft' THEN
RAISE EXCEPTION 'Only Draft decisions can receive Owner Sign-off'
USING ERRCODE = '22023';
END IF;

IF EXISTS (
SELECT 1
FROM public.decision_approval_requests
WHERE workspace_id = p_workspace_id
AND outcome = 'pending'
) OR EXISTS (
SELECT 1
FROM public.decision_multi_approvals
WHERE workspace_id = p_workspace_id
AND outcome = 'pending'
) THEN
RAISE EXCEPTION 'An approval request is still pending'
USING ERRCODE = '42501';
END IF;
-- Policy enforcement (Phase 2), corrected: Owner Sign-off is NOT
-- categorically blocked. It is blocked only when a policy actually
-- requires independent approval (more than one approver, multiple
-- designated authorities, or a designated authority other than the
-- signer), when policy prerequisites are unsatisfied, or when policy
-- blockers exist. Where permitted, the applicable policy versions and
-- evaluation results are preserved with the sign-off record.
IF v_ws.organization_id IS NOT NULL THEN
v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_lc.approval_cycle + 1, false);
IF (v_policy_result->>'policies_apply')::boolean THEN
v_has_blockers := jsonb_array_length(coalesce(v_policy_result->'blockers', '[]'::jsonb)) > 0;
SELECT count(*) INTO v_authority_count
FROM pg_catalog.jsonb_array_elements_text(v_policy_result->'designated_authorities') a;
v_independent_required := (v_policy_result->>'min_independent_approvers')::int > 1
OR v_authority_count > 1
OR (
v_authority_count = 1
AND (SELECT a::uuid FROM pg_catalog.jsonb_array_elements_text(v_policy_result->'designated_authorities') a LIMIT 1) IS DISTINCT FROM v_uid
);
v_req_owner := EXISTS (
SELECT 1 FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE r->>'code' = 'ACCOUNTABLE_OWNER' AND (r->>'satisfied')::boolean IS NOT TRUE
);
v_req_evidence := EXISTS (
SELECT 1 FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE r->>'code' = 'SUPPORTING_EVIDENCE' AND (r->>'satisfied')::boolean IS NOT TRUE
);
v_req_outcome := EXISTS (
SELECT 1 FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE r->>'code' = 'OUTCOME_COMMITMENTS' AND (r->>'satisfied')::boolean IS NOT TRUE
);
v_req_risk := EXISTS (
SELECT 1 FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE r->>'code' = 'RISK_ASSESSMENT' AND (r->>'satisfied')::boolean IS NOT TRUE
);
IF v_independent_required THEN
RAISE EXCEPTION 'Active governance policies require independent approval for this decision. Use the approval workflow.' USING ERRCODE = '42501';
ELSIF v_has_blockers THEN
RAISE EXCEPTION 'Policy requirements are unresolved: %', (
SELECT string_agg(b->>'message', ' ') FROM jsonb_array_elements(v_policy_result->'blockers') b
) USING ERRCODE = '22023';
ELSIF v_req_owner OR v_req_evidence OR v_req_outcome OR v_req_risk THEN
RAISE EXCEPTION 'Policy requirements are not satisfied: %', (
SELECT string_agg(r->>'label', ' ') FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE (r->>'satisfied')::boolean IS NOT TRUE
) USING ERRCODE = '22023';
END IF;
END IF;
END IF;

SELECT full_name INTO v_actor_name
FROM public.profiles
WHERE id = v_uid;

v_content := public.decision_material_content(p_workspace_id);
v_hash := encode(
sha256(convert_to(v_content::text, 'UTF8')),
'hex'
);

SELECT COALESCE(MAX(version_number), 0) + 1
INTO v_version_number
FROM public.decision_versions
WHERE workspace_id = p_workspace_id;

INSERT INTO public.decision_versions (
workspace_id,
version_number,
content_hash,
content,
created_by
)
VALUES (
p_workspace_id,
v_version_number,
v_hash,
v_content,
v_uid
)
RETURNING id INTO v_version_id;

v_new_cycle := v_lc.approval_cycle + 1;

INSERT INTO public.decision_owner_signoffs (
workspace_id,
version_id,
signed_by,
signed_by_name,
signed_by_role,
note
)
VALUES (
p_workspace_id,
v_version_id,
v_uid,
v_actor_name,
v_role,
v_note
);

UPDATE public.decision_lifecycles
SET
status = 'approved',
approver_user_id = NULL,
submitted_by = v_uid,
submitted_at = now(),
decided_by = v_uid,
decided_at = now(),
decision_note = v_note,
approval_cycle = v_new_cycle,
current_version_id = v_version_id,
bound_content_hash = v_hash,
updated_at = now()
WHERE workspace_id = p_workspace_id
RETURNING * INTO v_lc;

INSERT INTO public.decision_events (
workspace_id,
event_type,
actor_type,
actor_id,
payload
)
VALUES (
p_workspace_id,
'owner_signoff',
'user',
v_uid::text,
jsonb_build_object(
'from_status', 'draft',
'to_status', 'approved',
'approval_method', 'owner_signoff',
'independent_approval', false,
'justification', v_note,
'note', v_note,
'actor_name', v_actor_name,
'actor_role', v_role,
'approval_cycle', v_new_cycle,
'version_id', v_version_id,
'version_number', v_version_number,
'content_hash', v_hash,
'governance_evaluation', CASE WHEN v_policy_result IS NULL THEN NULL ELSE v_policy_result || jsonb_build_object('evaluation_ids', v_policy_result->'evaluation_ids') END
)
);

RETURN v_lc;
END;
$function$
