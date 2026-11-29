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
