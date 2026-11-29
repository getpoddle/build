/*
# Policy enforcement hooks in approval functions (Phase 2, task 3, part 2a)

Companion to 20261129030000 (evaluator). Replaces two approval functions
with verbatim bodies plus injected policy enforcement:

- `decision_multi_submit` — deterministic evaluation at submission;
  approvers must meet the policy minimum and include every designated
  authority; evaluation bound to the new approval cycle.
- `decision_multi_action` — before an individual approval is recorded:
  re-evaluate bound policy state, enforce designated-authority
  eligibility, and block on mid-cycle policy version changes.
  Rejections and change requests are never blocked.

With no active policies both behave exactly as before.
*/

CREATE OR REPLACE FUNCTION public.decision_multi_submit(p_workspace_id uuid, p_approvers uuid[], p_note text DEFAULT NULL::text)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_ws public.workspaces%ROWTYPE; v_lc public.decision_lifecycles%ROWTYPE;
 v_role text; v_hash text; v_content jsonb; v_version uuid; v_num integer; v_cycle integer; v_actor text; v_id uuid; v_count integer; v_policy_result jsonb; v_auth_uuid uuid;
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
 -- Policy enforcement (Phase 2): deterministic evaluation at submission.
 IF v_ws.organization_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.decision_governance_policies p
                WHERE p.organization_id = v_ws.organization_id AND p.is_active) THEN
  v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_cycle);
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
    RAISE EXCEPTION 'Policy requires at least % independent approvers',
     (v_policy_result->>'min_independent_approvers')::int USING ERRCODE='22023';
   END IF;
   FOR v_auth_uuid IN SELECT a::text::uuid FROM jsonb_array_elements(v_policy_result->'designated_authorities') a LOOP
    IF NOT (v_auth_uuid = ANY (p_approvers)) THEN
     RAISE EXCEPTION 'Policy requires a designated approval authority to be among the approvers' USING ERRCODE='22023';
    END IF;
   END LOOP;
   INSERT INTO public.decision_policy_cycle_bindings(workspace_id, approval_cycle, policy_id, policy_version_number, evaluation_id, bound_by)
   SELECT p_workspace_id, v_cycle, (ap->>'policy_id')::uuid, (ap->>'version_number')::int, e.evaluation_id, v_uid
   FROM jsonb_array_elements(v_policy_result->'applied_policies') ap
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
END $function$;

CREATE OR REPLACE FUNCTION public.decision_multi_action(p_workspace_id uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_ws public.workspaces%ROWTYPE; v_lc public.decision_lifecycles%ROWTYPE;
 v_req public.decision_multi_approvals%ROWTYPE; v_role text; v_actor text; v_outcome text; v_remaining integer; v_policy_result jsonb; v_bindings integer; v_has_authority boolean;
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
  -- Policy enforcement (Phase 2): verify bound policy state before an
  -- individual approval is recorded. Rejections and change requests are
  -- never blocked.
  IF p_action = 'approve' THEN
  SELECT count(*) INTO v_bindings
  FROM public.decision_policy_cycle_bindings b
  WHERE b.workspace_id = p_workspace_id AND b.approval_cycle = v_lc.approval_cycle;
  IF v_bindings > 0 THEN
   v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_lc.approval_cycle);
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
    SELECT jsonb_array_length(v_policy_result->'designated_authorities') > 0 INTO v_has_authority;
    IF v_has_authority THEN
     IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_policy_result->'designated_authorities') a
      WHERE a::text::uuid = v_uid
     ) THEN
      RAISE EXCEPTION 'Only a designated approval authority may approve under the active policy' USING ERRCODE='42501';
     END IF;
    END IF;
   END IF;
  END IF;
  IF EXISTS (
   SELECT 1 FROM public.decision_policy_cycle_bindings b
   JOIN public.decision_governance_policies p ON p.id = b.policy_id
   WHERE b.workspace_id = p_workspace_id AND b.approval_cycle = v_lc.approval_cycle
     AND p.version_number <> b.policy_version_number
  ) THEN
   RAISE EXCEPTION 'The policy changed after this approval cycle started. The decision must be resubmitted.' USING ERRCODE='22023';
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
      '"' || coalesce(nullif(btrim(v_ws.name),''),'Decision') || '" — ' || p_action ||
        '. Current status: ' || (SELECT status FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id),
      p_workspace_id,'decision',v_uid)
    ON CONFLICT (user_id,type,related_id) WHERE is_read=false AND related_type='decision'
    DO UPDATE SET title=EXCLUDED.title,content=EXCLUDED.content,actor_id=EXCLUDED.actor_id,created_at=now();
  END IF;
 SELECT * INTO v_lc FROM public.decision_lifecycles WHERE workspace_id=p_workspace_id;
 RETURN v_lc;
END $function$;
