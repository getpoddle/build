/*
# Policy enforcement hooks in approval functions (Phase 2, task 3, part 2)

Companion to 20261129030000 (evaluator). Replaces the four approval
functions with verbatim bodies plus injected policy enforcement:

- `decision_multi_submit` — deterministic evaluation at submission;
  approvers must meet the policy minimum and include every designated
  authority; evaluation bound to the new approval cycle.
- `decision_multi_action` — before an individual approval is recorded:
  re-evaluate bound policy state, enforce designated-authority
  eligibility, and block on mid-cycle policy version changes.
  Rejections and change requests are never blocked.
- `decision_lifecycle_action` — same evaluation and binding on
  'submit'; binding, requirement and authority verification on
  'approve' (rejections and change requests never blocked).
- `decision_owner_signoff` — blocked whenever any active organization
  policy applies: owner sign-off can never bypass independent-approval
  policies.

With no active policies all four behave exactly as before.
*/

-- ===== hooked decision_multi_submit =====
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

-- ===== hooked decision_multi_action =====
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

-- ===== hooked decision_lifecycle_action =====
CREATE OR REPLACE FUNCTION public.decision_lifecycle_action(p_workspace_id uuid, p_action text, p_note text DEFAULT NULL::text, p_approver_user_id uuid DEFAULT NULL::uuid)
 RETURNS decision_lifecycles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_uid uuid := auth.uid();
v_ws workspaces%ROWTYPE;
v_lc decision_lifecycles%ROWTYPE;
v_req decision_approval_requests%ROWTYPE;
v_role text;
v_approver_role text;
v_approver_name text;
v_actor_name text;
v_is_decision_owner boolean;
v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
v_event text;
v_from text;
v_to text;
v_req_outcome text;
v_hash text; v_content jsonb;
v_version_id uuid;
v_version_number integer;
v_new_cycle integer;
v_notify_user uuid;
v_notify_type text;
v_notify_title text;
v_notify_content text;
v_decision_name text;v_policy_result jsonb;
v_bindings_check integer;
v_has_authority boolean;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
END IF;

SELECT * INTO v_ws FROM workspaces WHERE id = p_workspace_id FOR UPDATE;
IF NOT FOUND THEN
RAISE EXCEPTION 'Decision not found' USING ERRCODE = 'P0002';
END IF;

v_role := get_workspace_role(p_workspace_id, v_uid);
IF v_role IS NULL THEN
RAISE EXCEPTION 'You are not a member of this workspace' USING ERRCODE = '42501';
END IF;

SELECT full_name INTO v_actor_name FROM profiles WHERE id = v_uid;

INSERT INTO decision_lifecycles (workspace_id) VALUES (p_workspace_id)
ON CONFLICT (workspace_id) DO NOTHING;

SELECT * INTO v_lc FROM decision_lifecycles WHERE workspace_id = p_workspace_id FOR UPDATE;

-- Phase 1.9A: legacy actions cannot operate on an active multi-approver cycle.
-- This check is inside the existing SECURITY DEFINER function, not a caller-settable GUC.
IF v_lc.status = 'under_review'
   AND EXISTS (
     SELECT 1 FROM public.decision_multi_approvals ma
     WHERE ma.workspace_id = p_workspace_id
       AND ma.approval_cycle = v_lc.approval_cycle
   ) THEN
  RAISE EXCEPTION 'Use the multi-approver workflow for this decision'
    USING ERRCODE = '42501';
END IF;

v_from := v_lc.status;
v_decision_name := COALESCE(NULLIF(btrim(v_ws.name), ''), 'your decision');

IF p_action IN ('submit', 'reopen', 'withdraw', 'amend') THEN
v_is_decision_owner := v_role IN ('owner', 'admin')
OR v_uid = v_ws.decision_owner_override_user_id
OR EXISTS (
SELECT 1 FROM domain_owners d
WHERE d.workspace_id = p_workspace_id
AND d.category_key = v_ws.decision_category
AND v_uid IN (d.owner_user_id, d.backup_owner_user_id)
);
IF v_is_decision_owner IS NOT TRUE THEN
RAISE EXCEPTION 'Only the decision owner can change this approval' USING ERRCODE = '42501';
END IF;
END IF;

IF p_action = 'submit' THEN
IF v_from <> 'draft' THEN
RAISE EXCEPTION 'Only a Draft decision can be submitted (current status: %)', v_from USING ERRCODE = '22023';
END IF;
IF p_approver_user_id IS NULL OR p_approver_user_id = v_uid THEN
RAISE EXCEPTION 'Choose an approver other than yourself' USING ERRCODE = '22023';
END IF;
SELECT role INTO v_approver_role FROM workspace_members
WHERE workspace_id = p_workspace_id AND user_id = p_approver_user_id;
IF v_approver_role IS NULL OR v_approver_role NOT IN ('owner', 'admin') THEN
RAISE EXCEPTION 'The approver must be an owner or admin of this workspace' USING ERRCODE = '22023';
END IF;
IF v_lc.approval_cycle > 0 AND v_note IS NULL THEN
RAISE EXCEPTION 'Explain what changed before resubmitting' USING ERRCODE = '22023';
END IF;

SELECT full_name INTO v_approver_name FROM profiles WHERE id = p_approver_user_id;

v_content := public.decision_material_content(p_workspace_id);
         v_hash := pg_catalog.encode(
             pg_catalog.sha256(
                 pg_catalog.convert_to(v_content::text, 'UTF8')
             ),
             'hex'
         );
SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_version_number
FROM decision_versions WHERE workspace_id = p_workspace_id;
INSERT INTO decision_versions (workspace_id, version_number, content_hash, content, created_by)
VALUES (p_workspace_id, v_version_number, v_hash, v_content, v_uid)
RETURNING id INTO v_version_id;

v_new_cycle := v_lc.approval_cycle + 1;
-- Policy enforcement (Phase 2): deterministic evaluation at submission.
IF v_ws.organization_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM public.decision_governance_policies p
               WHERE p.organization_id = v_ws.organization_id AND p.is_active) THEN
v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_new_cycle);
IF (v_policy_result->>'policies_apply')::boolean THEN
IF jsonb_array_length(coalesce(v_policy_result->'blockers', '[]'::jsonb)) > 0 THEN
RAISE EXCEPTION 'Policy requirements are unresolved: %', (
SELECT string_agg(b->>'message', ' ') FROM jsonb_array_elements(v_policy_result->'blockers') b
) USING ERRCODE = '22023';
END IF;
IF (v_policy_result->>'all_satisfied')::boolean IS NOT TRUE THEN
RAISE EXCEPTION 'Policy requirements are not satisfied: %', (
SELECT string_agg(r->>'label', ' ') FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE (r->>'satisfied')::boolean IS NOT TRUE
) USING ERRCODE = '22023';
END IF;
IF jsonb_array_length(v_policy_result->'designated_authorities') > 0
AND NOT EXISTS (
SELECT 1 FROM jsonb_array_elements(v_policy_result->'designated_authorities') a
WHERE a::text::uuid = p_approver_user_id
) THEN
RAISE EXCEPTION 'The assigned approver must be a designated approval authority under the active policy' USING ERRCODE = '22023';
END IF;
INSERT INTO public.decision_policy_cycle_bindings(workspace_id, approval_cycle, policy_id, policy_version_number, evaluation_id, bound_by)
SELECT p_workspace_id, v_new_cycle, (ap->>'policy_id')::uuid, (ap->>'version_number')::int, e.evaluation_id, v_uid
FROM jsonb_array_elements(v_policy_result->'applied_policies') ap
JOIN LATERAL (
    SELECT id AS evaluation_id
    FROM public.decision_policy_evaluations ev
    WHERE ev.workspace_id = p_workspace_id
      AND ev.approval_cycle IS NOT DISTINCT FROM v_new_cycle
      AND ev.policy_id = (ap->>'policy_id')::uuid
      AND ev.policy_version_number = (ap->>'version_number')::int
    ORDER BY ev.created_at DESC, ev.id DESC
    LIMIT 1
) e ON true;
END IF;
END IF;

INSERT INTO decision_approval_requests (
workspace_id, version_id, approval_cycle, approver_user_id, submitted_by, submission_note,
submitted_by_name, submitted_by_role, approver_name, approver_role
) VALUES (
p_workspace_id, v_version_id, v_new_cycle, p_approver_user_id, v_uid, v_note,
v_actor_name, v_role, v_approver_name, v_approver_role
);

v_to := 'under_review';
v_event := 'approval_submitted';
UPDATE decision_lifecycles SET
status = v_to,
approver_user_id = p_approver_user_id,
submitted_by = v_uid,
submitted_at = now(),
approval_cycle = v_new_cycle,
current_version_id = v_version_id,
bound_content_hash = v_hash,
decided_by = NULL,
decided_at = NULL,
decision_note = NULL,
updated_at = now()
WHERE workspace_id = p_workspace_id;

v_notify_user := p_approver_user_id;
v_notify_type := CASE WHEN v_lc.approval_cycle > 0 THEN 'approval_resubmitted' ELSE 'approval_requested' END;
v_notify_title := CASE WHEN v_lc.approval_cycle > 0 THEN 'Decision resubmitted for approval' ELSE 'Approval requested' END;
v_notify_content := '"' || v_decision_name || '" is waiting for your review.';

ELSIF p_action IN ('approve', 'reject', 'request_changes') THEN
IF v_from <> 'under_review' THEN
RAISE EXCEPTION 'This decision is not under review (current status: %)', v_from USING ERRCODE = '22023';
END IF;
IF v_uid IS DISTINCT FROM v_lc.approver_user_id THEN
RAISE EXCEPTION 'Only the assigned approver can decide on this decision' USING ERRCODE = '42501';
END IF;
IF v_role NOT IN ('owner', 'admin') THEN
RAISE EXCEPTION 'Approver no longer has owner or admin access' USING ERRCODE = '42501';
END IF;

SELECT * INTO v_req FROM decision_approval_requests
WHERE workspace_id = p_workspace_id AND outcome = 'pending' FOR UPDATE;
IF NOT FOUND THEN
RAISE EXCEPTION 'No pending approval request for this decision' USING ERRCODE = 'P0002';
END IF;
IF decision_material_hash(p_workspace_id) IS DISTINCT FROM v_lc.bound_content_hash THEN
RAISE EXCEPTION 'The decision changed after it was submitted. It must be resubmitted.' USING ERRCODE = '22023';
END IF;
-- Policy enforcement (Phase 2): verify bound policy state before the
-- approval is recorded. Rejections and change requests are never blocked.
IF p_action = 'approve' THEN
SELECT count(*) INTO v_bindings_check
FROM public.decision_policy_cycle_bindings
WHERE workspace_id = p_workspace_id AND approval_cycle = v_lc.approval_cycle;
IF v_bindings_check > 0 THEN
v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_lc.approval_cycle);
IF (v_policy_result->>'policies_apply')::boolean THEN
IF jsonb_array_length(coalesce(v_policy_result->'blockers', '[]'::jsonb)) > 0 THEN
RAISE EXCEPTION 'Policy requirements are unresolved: %', (
SELECT string_agg(b->>'message', ' ') FROM jsonb_array_elements(v_policy_result->'blockers') b
) USING ERRCODE = '22023';
END IF;
IF (v_policy_result->>'all_satisfied')::boolean IS NOT TRUE THEN
RAISE EXCEPTION 'Policy requirements are not satisfied: %', (
SELECT string_agg(r->>'label', ' ') FROM jsonb_array_elements(v_policy_result->'requirements') r
WHERE (r->>'satisfied')::boolean IS NOT TRUE
) USING ERRCODE = '22023';
END IF;
SELECT jsonb_array_length(v_policy_result->'designated_authorities') > 0 INTO v_has_authority;
IF v_has_authority AND NOT EXISTS (
SELECT 1 FROM jsonb_array_elements(v_policy_result->'designated_authorities') a
WHERE a::text::uuid = v_uid
) THEN
RAISE EXCEPTION 'Only a designated approval authority may approve under the active policy' USING ERRCODE = '42501';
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
RAISE EXCEPTION 'The policy changed after this approval cycle started. The decision must be resubmitted.' USING ERRCODE = '22023';
END IF;
END IF;


IF p_action = 'approve' THEN
v_to := 'approved';
v_event := 'approval_approved';
v_req_outcome := 'approved';
v_notify_type := 'approval_approved';
v_notify_title := 'Decision approved';
v_notify_content := '"' || v_decision_name || '" was approved.';
ELSIF p_action = 'reject' THEN
IF v_note IS NULL THEN
RAISE EXCEPTION 'A reason is required to reject a decision' USING ERRCODE = '22023';
END IF;
v_to := 'rejected';
v_event := 'approval_rejected';
v_req_outcome := 'rejected';
v_notify_type := 'approval_rejected';
v_notify_title := 'Decision rejected';
v_notify_content := '"' || v_decision_name || '" was rejected: ' || v_note;
ELSE
IF v_note IS NULL THEN
RAISE EXCEPTION 'Describe the changes needed before returning the decision to Draft' USING ERRCODE = '22023';
END IF;
v_to := 'draft';
v_event := 'approval_changes_requested';
v_req_outcome := 'changes_requested';
v_notify_type := 'approval_changes_requested';
v_notify_title := 'Changes requested';
v_notify_content := 'Changes were requested on "' || v_decision_name || '": ' || v_note;
END IF;

UPDATE decision_approval_requests SET
outcome = v_req_outcome, decided_by = v_uid, decided_at = now(), justification = v_note,
decided_by_name = v_actor_name, decided_by_role = v_role
WHERE id = v_req.id;

UPDATE decision_lifecycles SET
status = v_to,
decided_by = v_uid,
decided_at = now(),
decision_note = v_note,
revision_count = revision_count + CASE WHEN p_action = 'request_changes' THEN 1 ELSE 0 END,
updated_at = now()
WHERE workspace_id = p_workspace_id;

v_notify_user := v_lc.submitted_by;

ELSIF p_action = 'withdraw' THEN
IF v_from <> 'under_review' THEN
RAISE EXCEPTION 'Only a decision under review can be withdrawn (current status: %)', v_from USING ERRCODE = '22023';
END IF;
v_to := 'draft';
v_event := 'approval_withdrawn';

UPDATE decision_approval_requests SET
outcome = 'withdrawn', decided_by = v_uid, decided_at = now(), justification = v_note,
decided_by_name = v_actor_name, decided_by_role = v_role
WHERE workspace_id = p_workspace_id AND outcome = 'pending';

UPDATE decision_lifecycles SET
status = v_to, decision_note = v_note, updated_at = now()
WHERE workspace_id = p_workspace_id;

ELSIF p_action = 'reopen' THEN
IF v_from <> 'rejected' THEN
RAISE EXCEPTION 'Only a rejected decision can be reopened (current status: %)', v_from USING ERRCODE = '22023';
END IF;
v_to := 'draft';
v_event := 'approval_reopened';
UPDATE decision_lifecycles SET
status = v_to, decision_note = v_note, updated_at = now()
WHERE workspace_id = p_workspace_id;

ELSIF p_action = 'amend' THEN
IF v_from <> 'approved' THEN
RAISE EXCEPTION 'Only an approved decision can be amended (current status: %)', v_from USING ERRCODE = '22023';
END IF;
IF v_note IS NULL THEN
RAISE EXCEPTION 'Describe what is changing before amending an approved decision' USING ERRCODE = '22023';
END IF;
v_to := 'draft';
v_event := 'approval_amended';
UPDATE decision_lifecycles SET
status = v_to, decision_note = v_note, updated_at = now()
WHERE workspace_id = p_workspace_id;

ELSE
RAISE EXCEPTION 'Unknown action: %', p_action USING ERRCODE = '22023';
END IF;

SELECT * INTO v_lc FROM decision_lifecycles WHERE workspace_id = p_workspace_id;

INSERT INTO decision_events (workspace_id, event_type, actor_type, actor_id, payload)
VALUES (
p_workspace_id, v_event, 'user', v_uid::text,
jsonb_build_object(
'from_status', v_from,
'to_status', v_to,
'justification', v_note,
'approver_user_id', v_lc.approver_user_id,
'approval_cycle', v_lc.approval_cycle,
'version_id', v_lc.current_version_id,
'content_hash', v_lc.bound_content_hash,
'actor_name', v_actor_name,
'actor_role', v_role
)
);

IF v_notify_user IS NOT NULL THEN
INSERT INTO notifications (user_id, type, title, content, related_id, related_type, actor_id)
VALUES (v_notify_user, v_notify_type, v_notify_title, v_notify_content, p_workspace_id, 'decision', v_uid)
ON CONFLICT (user_id, type, related_id) WHERE is_read = false AND related_type = 'decision'
DO UPDATE SET
title = EXCLUDED.title,
content = EXCLUDED.content,
actor_id = EXCLUDED.actor_id,
created_at = now();
END IF;

RETURN v_lc;
END;
$function$;

-- ===== hooked decision_owner_signoff =====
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
    -- Policy enforcement (Phase 2): an owner sign-off can never bypass
    -- active independent-approval policies.
    IF v_ws.organization_id IS NOT NULL THEN
        v_policy_result := public.evaluate_decision_governance_policies(p_workspace_id, v_lc.approval_cycle + 1);
        IF (v_policy_result->>'policies_apply')::boolean THEN
            RAISE EXCEPTION 'Active governance policies require independent approval for this decision'
                USING ERRCODE = '42501';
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
            'content_hash', v_hash
        )
    );

    RETURN v_lc;
END;
$function$;
