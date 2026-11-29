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
SELECT string_agg(b->>'message', ' ') FROM jsonb_array_elements(v_policy_result->'blockers') b
) USING ERRCODE='22023';
END IF;
IF (v_policy_result->>'all_satisfied')::boolean IS NOT TRUE THEN
RAISE EXCEPTION 'Policy requirements are not satisfied: %', (
SELECT string_agg(r->>'label', ' ') FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE (r->>'satisfied')::boolean IS NOT TRUE
) USING ERRCODE='22023';
END IF;
END IF;
END IF;
END IF;

IF p_action<>'approve' AND nullif(btrim(coalesce(p_note,'')),'') IS NULL THEN RAISE EXCEPTION 'Reason required'; END IF;
v_outcome:=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'changes_requested' END;
-- 'approve' -> 'approved', 'reject' -> 'rejected'
PERFORM set_config('poddle.multi_approval_write','allowed',true);
UPDATE public.decision_multi_approvals SET outcome=v_outcome,decided_at=now(),decided_by=v_uid,
decided_by_name=v_actor,decided_by_role=v_role,note=p_note WHERE id=v_req.id;
IF p_action<>'approve' THEN
UPDATE public.decision_multi_approvals SET outcome='withdrawn',decided_at=now(),decided_by=v_uid,
decided_by_name=v_actor,decided_by_role=v_role,note='Cycle closed by '||p_action
WHERE workspace_id=p_workspace_id AND approval_cycle=v_lc.approval_cycle AND outcome='pending';
UPDATE public.decision_lifecycles SET status=CASE WHEN p_action='reject' THEN 'rejected' ELSE 'draft' END,
decided_by=v_uid,decided_at=now(),decision_note=p_note,
revision_count=revision_count+CASE WHEN p_action='request_changes' THEN 1 ELSE 0 END,updated_at=now()
WHERE workspace_id=p_workspace_id;
ELSE
SELECT count(*) INTO v_remaining FROM public.decision_multi_approvals WHERE workspace_id=p_workspace_id
AND approval_cycle=v_lc.approval_cycle AND outcome='pending';
IF v_remaining=0 THEN
SELECT count(*) INTO v_approved_count FROM public.decision_multi_approvals
WHERE workspace_id=p_workspace_id AND approval_cycle=v_lc.approval_cycle AND outcome='approved';
FOR v_auth_uuid IN SELECT a::uuid FROM pg_catalog.jsonb_array_elements_text(coalesce(v_policy_result->'designated_authorities','[]'::jsonb)) a LOOP
IF NOT EXISTS (
SELECT 1 FROM public.decision_multi_approvals ma
WHERE ma.workspace_id=p_workspace_id AND ma.approval_cycle=v_lc.approval_cycle
AND ma.approver_user_id=v_auth_uuid AND ma.outcome='approved'
) THEN
RAISE EXCEPTION 'Final authorization is blocked: a designated approval authority has not approved' USING ERRCODE='22023';
END IF;
END LOOP;
IF v_approved_count < coalesce((v_policy_result->>'min_independent_approvers')::int, 0) THEN
RAISE EXCEPTION 'Final authorization is blocked: policy requires at least % independent approvers',
coalesce((v_policy_result->>'min_independent_approvers')::int, 0) USING ERRCODE='22023';
END IF;
UPDATE public.decision_lifecycles SET status='approved',decided_by=v_uid,decided_at=now(),decision_note=p_note,updated_at=now()
WHERE workspace_id=p_workspace_id;
END IF;
END IF;
END IF;
INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
VALUES(p_workspace_id, CASE p_action WHEN 'approve' THEN 'approval_approved' WHEN 'reject' THEN 'approval_rejected'
WHEN 'request_changes' THEN 'approval_changes_requested' ELSE 'approval_withdrawn' END,
'user',v_uid::text,jsonb_build_object('approval_method','multi','approval_cycle',v_lc.approval_cycle,
'individual_action',p_action,'final_status',(SELECT status FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id),
'note',p_note));
-- Notify the original submitter of individual approver actions.
IF v_lc.submitted_by IS NOT NULL AND v_lc.submitted_by <> v_uid THEN
INSERT INTO public.notifications(user_id,type,title,content,related_id,related_type,actor_id)
VALUES(v_lc.submitted_by,
CASE p_action WHEN 'approve' THEN 'approval_approved'
WHEN 'reject' THEN 'approval_rejected'
WHEN 'request_changes' THEN 'approval_changes_requested'
ELSE 'approval_withdrawn' END,
CASE p_action WHEN 'approve' THEN 'Approver recorded approval'
WHEN 'reject' THEN 'Decision rejected'
WHEN 'request_changes' THEN 'Changes requested'
ELSE 'Approval withdrawn' END,
'"' || coalesce(nullif(btrim(v_ws.name),''),'Decision') || '" â ' || p_action ||
'. Current status: ' || (SELECT status FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id),
p_workspace_id,'decision',v_uid)
ON CONFLICT (user_id,type,related_id) WHERE is_read=false AND related_type='decision'
DO UPDATE SET title=EXCLUDED.title,content=EXCLUDED.content,actor_id=EXCLUDED.actor_id,created_at=now();
END IF;
SELECT * INTO v_lc FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id;
RETURN v_lc;
END $function$
