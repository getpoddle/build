-- Phase 9 review candidate, only after the Phase 8 binding. Not a migration.
-- An authenticated human's immutable recommendation is not an execution permit.
CREATE TABLE public.enterprise_api_bound_human_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 authorization_id uuid NOT NULL REFERENCES public.enterprise_api_action_policy_bindings(authorization_id) ON DELETE RESTRICT,
 reviewer_id uuid NOT NULL,
 binding_digest text NOT NULL CHECK(binding_digest ~ '^[0-9a-f]{64}$'),
 membership_digest text NOT NULL CHECK(membership_digest ~ '^[0-9a-f]{64}$'),
 verdict text NOT NULL CHECK(verdict IN ('approve','reject','escalate')),
 rationale text NOT NULL CHECK(length(btrim(rationale)) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(authorization_id,reviewer_id)
);
ALTER TABLE public.enterprise_api_bound_human_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_bound_human_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_bound_human_reviews TO service_role;

-- Scope to captured applicable policies; never invent a designated approver.
-- All explicit designated authorities must participate, even if the numeric
-- policy minimum is lower. Where none/fewer are eligible, escalate rather
-- than letting an arbitrary organization administrator approve.
CREATE FUNCTION public.enterprise_api_bound_designated_reviewers(p_authorization uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT coalesce(array_agg(DISTINCT d.value::uuid ORDER BY d.value::uuid),'{}'::uuid[])
 FROM public.enterprise_api_action_policy_bindings b
 CROSS JOIN LATERAL jsonb_array_elements(b.input_snapshot->'policies') p
 CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'designated_authorities')='array'
    THEN p->'designated_authorities' ELSE '[]'::jsonb END) d(value)
 WHERE current_user='service_role' AND b.authorization_id=p_authorization
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(b.input_snapshot->'preflight'->'applied_policies') a WHERE a->>'policy_id'=p->>'id')
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_bound_designated_reviewers(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_bound_designated_reviewers(uuid) TO service_role;

-- Private helper: identity from a verified app session, not a caller field.
-- Reject known conflicts (grant provisioner, workspace owner, domain owner).
-- Current membership must match the receipt's member record at read time.
CREATE FUNCTION public.enterprise_api_bound_review_membership(p_authorization uuid,p_actor uuid,p_designated boolean)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT CASE WHEN count(*)=1 THEN min(encode(sha256(convert_to(to_jsonb(m)::text,'UTF8')),'hex')) ELSE NULL END
 FROM public.enterprise_api_action_requests r JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id
 JOIN public.enterprise_accounts e ON e.id=g.account_id
 JOIN public.workspaces w ON w.id=r.decision_id AND w.organization_id=e.organization_id AND w.api_origin_account_id=e.id AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
 JOIN public.organization_members m ON m.organization_id=e.organization_id AND m.user_id=p_actor
 WHERE current_user='service_role' AND r.id=p_authorization AND p_actor IS NOT NULL
 AND (CASE WHEN p_designated THEN
   p_actor=ANY(public.enterprise_api_bound_designated_reviewers(r.id))
   AND p_actor IS DISTINCT FROM g.provisioned_by AND p_actor IS DISTINCT FROM w.owner_id
   AND NOT EXISTS(SELECT 1 FROM public.domain_owners d WHERE d.workspace_id=w.id AND d.owner_user_id=p_actor)
   AND EXISTS(SELECT 1 FROM public.enterprise_api_action_policy_bindings b
     CROSS JOIN LATERAL jsonb_array_elements(b.input_snapshot->'preflight'->'applied_policies') a
     JOIN public.decision_governance_policies p ON p.id::text=a->>'policy_id' AND p.organization_id=e.organization_id
     WHERE b.authorization_id=r.id AND p.is_active AND p_actor=ANY(p.designated_authorities))
  ELSE m.role IN ('owner','admin') END)
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_bound_review_membership(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_bound_review_membership(uuid,uuid,boolean) TO service_role;

-- A private read-time aggregate. A rejection/escalation is never converted to an
-- approval by removing a reviewer. Positive recommendations count only while
-- the original member record and exact captured input digest still match.
CREATE FUNCTION public.enterprise_api_bound_human_review_summary(p_authorization uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b public.enterprise_api_action_policy_bindings%ROWTYPE; ids uuid[]; eligible int; required int; approvals int; rejections int; escalations int; stale boolean; active boolean; state text; snap jsonb; total int;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=p_authorization;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT EXISTS(
  SELECT 1 FROM public.enterprise_api_action_requests r JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id
  JOIN public.enterprise_api_keys k ON k.id=g.key_id AND k.account_id=g.account_id
  JOIN public.enterprise_accounts e ON e.id=g.account_id
  JOIN public.workspaces w ON w.id=r.decision_id AND w.organization_id=e.organization_id AND w.api_origin_account_id=e.id AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
  WHERE r.id=p_authorization AND NOT EXISTS(
   SELECT 1 FROM unnest(ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification']) s(product)
   WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,s.product) z WHERE z.account_id=g.account_id AND z.key_id=g.key_id))
 ) INTO active;
 IF active THEN snap:=public.enterprise_api_action_policy_inputs(p_authorization); END IF;
 stale:=snap IS NULL OR encode(sha256(convert_to(snap::text,'UTF8')),'hex') IS DISTINCT FROM b.input_digest;
 ids:=public.enterprise_api_bound_designated_reviewers(p_authorization);
 required:=greatest(coalesce((b.result->>'required_approver_count')::int,0),cardinality(ids),1);
 SELECT count(*) INTO eligible FROM unnest(ids) d(actor) WHERE public.enterprise_api_bound_review_membership(p_authorization,d.actor,true) IS NOT NULL;
 SELECT count(*) FILTER(WHERE verdict='approve' AND NOT stale AND
  h.membership_digest=public.enterprise_api_bound_review_membership(p_authorization,h.reviewer_id,true)),
  count(*) FILTER(WHERE verdict='reject'),count(*) FILTER(WHERE verdict='escalate'),count(*)
 INTO approvals,rejections,escalations,total FROM public.enterprise_api_bound_human_reviews h WHERE h.authorization_id=p_authorization AND h.binding_digest=b.input_digest;
 state:=CASE WHEN NOT active THEN 'inactive_credential'
  WHEN b.result->>'gate_status'='denied' THEN 'denied'
  WHEN stale THEN 'stale'
  WHEN rejections>0 THEN 'rejected'
  WHEN escalations>0 OR eligible<required OR cardinality(ids)>100 THEN 'escalation_required'
  WHEN approvals>=required THEN 'required_reviews_recorded' ELSE 'pending_review' END;
 RETURN jsonb_build_object('status',state,'binding_digest',b.input_digest,'matches_current_inputs',NOT stale,
  'required_review_count',required,'eligible_designated_count',eligible,'current_approval_count',approvals,
  'rejection_count',rejections,'escalation_count',escalations,'recorded_review_count',total,
  'execution_allowed',false,'approval_status','not_granted');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_bound_human_review_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_bound_human_review_summary(uuid) TO service_role;

-- Writes require the binding digest from the displayed record. Service role
-- only: the Edge Function derives actor from a validated user session.
-- One immutable receipt per person/binding, serialized against other receipts.
CREATE FUNCTION public.enterprise_api_record_bound_human_review(p_actor uuid,p_authorization uuid,p_binding_digest text,p_verdict text,p_rationale text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b public.enterprise_api_action_policy_bindings%ROWTYPE; s jsonb; member_hash text; receipt uuid; d uuid; a uuid;
BEGIN
 IF current_user<>'service_role' OR p_actor IS NULL OR p_authorization IS NULL THEN RETURN NULL; END IF;
 IF p_binding_digest IS NULL OR p_binding_digest !~ '^[0-9a-f]{64}$' OR p_verdict IS NULL OR p_verdict NOT IN ('approve','reject','escalate') OR p_rationale IS NULL OR length(btrim(p_rationale)) NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END IF;
 member_hash:=public.enterprise_api_bound_review_membership(p_authorization,p_actor,true);
 IF member_hash IS NULL AND p_verdict='escalate' THEN member_hash:=public.enterprise_api_bound_review_membership(p_authorization,p_actor,false); END IF;
 IF member_hash IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_authorization::text,913760));
 SELECT * INTO b FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=p_authorization;
 IF NOT FOUND THEN RETURN NULL; END IF;
 s:=public.enterprise_api_bound_human_review_summary(p_authorization);
 IF p_binding_digest IS DISTINCT FROM b.input_digest OR s->>'matches_current_inputs' IS DISTINCT FROM 'true' OR s->>'status'='inactive_credential' THEN RETURN jsonb_build_object('status','stale','execution_allowed',false); END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_bound_human_reviews WHERE authorization_id=p_authorization AND reviewer_id=p_actor) THEN RETURN jsonb_build_object('status','duplicate','execution_allowed',false); END IF;
 IF p_verdict='approve' AND s->>'status' NOT IN ('pending_review','escalation_required') THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
 -- A previously recorded rejection/escalation never reopens approval. A
 -- missing authority can still record its own recommendation, but cannot
 -- complete the group review until a fresh, correctly configured binding.
 IF p_verdict='approve' AND ((s->>'rejection_count')::int>0 OR (s->>'escalation_count')::int>0) THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
 IF p_verdict='reject' AND s->>'status'='denied' THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
 -- Recheck eligibility immediately prior to insertion; a later membership
 -- change is revalidated by summary; nothing in this path permits execution.
 IF p_verdict='escalate' THEN
  member_hash:=coalesce(public.enterprise_api_bound_review_membership(p_authorization,p_actor,true),public.enterprise_api_bound_review_membership(p_authorization,p_actor,false));
 ELSE member_hash:=public.enterprise_api_bound_review_membership(p_authorization,p_actor,true); END IF;
 IF member_hash IS NULL THEN RETURN NULL; END IF;
 INSERT INTO public.enterprise_api_bound_human_reviews(authorization_id,reviewer_id,binding_digest,membership_digest,verdict,rationale)
 VALUES(p_authorization,p_actor,p_binding_digest,member_hash,p_verdict,btrim(p_rationale)) ON CONFLICT(authorization_id,reviewer_id) DO NOTHING RETURNING id INTO receipt;
 IF receipt IS NULL THEN RETURN jsonb_build_object('status','duplicate','execution_allowed',false); END IF;
 SELECT r.decision_id,g.account_id INTO d,a FROM public.enterprise_api_action_requests r JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id WHERE r.id=p_authorization;
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(d,'team_note','user',p_actor::text,jsonb_build_object('action','api_bound_human_review','authorization_id',p_authorization,'review_id',receipt,'binding_digest',p_binding_digest,'account_id',a,'verdict',p_verdict,'execution_allowed',false));
 RETURN jsonb_build_object('status','recorded','review_id',receipt,'execution_allowed',false,'human_review',public.enterprise_api_bound_human_review_summary(p_authorization));
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_bound_human_review(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_record_bound_human_review(uuid,uuid,text,text,text) TO service_role;

-- My Approvals: only captured, currently designated eligible reviewers. Agent
-- Workforce: current organization owner/admin can inspect the selected org and
-- record escalation (not approve unless independently designated).
CREATE FUNCTION public.enterprise_api_list_bound_human_reviews(p_actor uuid,p_organization uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE v jsonb:='[]'; x record; s jsonb; own_review jsonb; can_approve boolean; can_escalate boolean; more boolean:=false; n int:=0;
BEGIN
 IF current_user<>'service_role' OR p_actor IS NULL THEN RETURN NULL; END IF;
 IF p_organization IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=p_organization AND user_id=p_actor AND role IN ('owner','admin')) THEN RETURN NULL; END IF;
 FOR x IN
 SELECT r.id,r.decision_id,r.proposed_action,r.created_at,g.agent_name,w.name,w.description,b.input_digest,b.result
 FROM public.enterprise_api_action_policy_bindings b JOIN public.enterprise_api_action_requests r ON r.id=b.authorization_id
 JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id JOIN public.enterprise_accounts a ON a.id=g.account_id
 JOIN public.workspaces w ON w.id=r.decision_id AND w.organization_id=a.organization_id AND w.api_origin_account_id=a.id AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
 WHERE EXISTS(SELECT 1 FROM public.organization_members m WHERE m.organization_id=a.organization_id AND m.user_id=p_actor)
 AND (CASE WHEN p_organization IS NOT NULL THEN a.organization_id=p_organization ELSE public.enterprise_api_bound_review_membership(r.id,p_actor,true) IS NOT NULL END)
 ORDER BY r.created_at DESC,r.id DESC LIMIT 51
 LOOP
  n:=n+1;IF n=51 THEN more:=true;EXIT;END IF;
  s:=public.enterprise_api_bound_human_review_summary(x.id);
  SELECT jsonb_build_object('verdict',h.verdict,'review_id',h.id,'recorded_at',h.created_at) INTO own_review FROM public.enterprise_api_bound_human_reviews h WHERE h.authorization_id=x.id AND h.reviewer_id=p_actor;
  can_approve:=own_review IS NULL AND s->>'matches_current_inputs'='true' AND s->>'status' IN ('pending_review','escalation_required')
   AND (s->>'rejection_count')::int=0 AND (s->>'escalation_count')::int=0 AND public.enterprise_api_bound_review_membership(x.id,p_actor,true) IS NOT NULL;
  can_escalate:=own_review IS NULL AND s->>'matches_current_inputs'='true' AND s->>'status'<>'inactive_credential'
   AND (public.enterprise_api_bound_review_membership(x.id,p_actor,true) IS NOT NULL OR public.enterprise_api_bound_review_membership(x.id,p_actor,false) IS NOT NULL);
  v:=v||jsonb_build_object('authorization_id',x.id,'decision_id',x.decision_id,'decision_title',x.name,'decision_context',x.description,
   'agent_name',x.agent_name,'proposed_action',x.proposed_action,'created_at',x.created_at,'binding_digest',x.input_digest,'policy_binding',x.result,
   'human_review',s,'own_review',own_review,'can_approve',can_approve,'can_escalate',can_escalate,
   'can_reject',own_review IS NULL AND s->>'matches_current_inputs'='true' AND s->>'status' NOT IN ('inactive_credential','denied') AND public.enterprise_api_bound_review_membership(x.id,p_actor,true) IS NOT NULL);
 END LOOP;
 RETURN jsonb_build_object('status','ok','reviews',v,'truncated',more,'execution_allowed',false);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_list_bound_human_reviews(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_list_bound_human_reviews(uuid,uuid) TO service_role;

-- Agent uses the original scope-checked policy-mode recovery. No reviewer IDs,
-- notes, or private snapshot are disclosed to the external agent.
CREATE FUNCTION public.enterprise_api_read_bound_action_with_human_review(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b jsonb; s jsonb;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 b:=public.enterprise_api_read_bound_action(p_digest,p_request);
 IF b IS NULL THEN RETURN NULL; END IF;
 s:=public.enterprise_api_bound_human_review_summary((b->>'authorization_id')::uuid);
 IF s IS NULL THEN RETURN NULL; END IF;
 RETURN b||jsonb_build_object('human_review',s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_bound_action_with_human_review(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_bound_action_with_human_review(text,uuid) TO service_role;
