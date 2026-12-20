-- P0 follow-up. Apply after execution outcome receipts and human review helpers.
-- A human determination is append-only, tied to the exact receipt set and
-- current review authority. It is not proof of external truth or execution.
CREATE TABLE public.enterprise_api_execution_outcome_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 permit_id uuid NOT NULL REFERENCES public.enterprise_api_execution_permits(id) ON DELETE RESTRICT,
 reviewer_id uuid NOT NULL,
 review_digest text NOT NULL CHECK(review_digest ~ '^[0-9a-f]{64}$'),
 selected_receipt_id uuid REFERENCES public.enterprise_api_execution_outcomes(id) ON DELETE RESTRICT,
 selected_outcome text CHECK(selected_outcome IN ('succeeded','failed')),
 selected_result_digest text CHECK(selected_result_digest ~ '^[0-9a-f]{64}$'),
 rationale text NOT NULL CHECK(length(btrim(rationale)) BETWEEN 1 AND 2000),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((selected_receipt_id IS NULL)=(selected_outcome IS NULL) AND (selected_receipt_id IS NULL)=(selected_result_digest IS NULL)),
 UNIQUE(permit_id,review_digest,reviewer_id)
);
ALTER TABLE public.enterprise_api_execution_outcome_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_execution_outcome_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_execution_outcome_reviews TO service_role;

-- Historical reporting is independent of permission to execute now. Require
-- current owning organization membership and active Outcome Intelligence
-- commercial access, not an active original agent/executor key.
CREATE FUNCTION public.enterprise_api_outcome_review_access(p_permit uuid,p_actor uuid,p_designated boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM public.enterprise_api_execution_permits ep
 JOIN public.enterprise_api_execution_permit_terminals t ON t.permit_id=ep.id AND t.status='consumed'
 JOIN public.enterprise_api_action_requests r ON r.id=ep.authorization_id
 JOIN public.enterprise_accounts a ON a.id=ep.account_id AND a.status='active'
 JOIN public.workspaces w ON w.id=r.decision_id AND w.api_origin_account_id=a.id AND w.organization_id=a.organization_id AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
 JOIN public.organization_members m ON m.organization_id=a.organization_id AND m.user_id=p_actor
 JOIN public.enterprise_api_action_verifiers v ON v.id=ep.verifier_id
 WHERE ep.id=p_permit AND (CASE WHEN p_designated THEN
   public.enterprise_api_bound_review_membership(ep.authorization_id,p_actor,true) IS NOT NULL AND p_actor IS DISTINCT FROM v.provisioned_by
   ELSE m.role IN ('owner','admin') END)
 AND EXISTS(SELECT 1 FROM public.enterprise_api_entitlements en JOIN public.enterprise_api_products pr ON pr.code=en.product_code
  JOIN public.enterprise_contracts c ON c.account_id=en.account_id AND c.id=en.contract_id
  JOIN public.enterprise_licences l ON l.account_id=en.account_id AND l.organization_id=a.organization_id AND l.contract_id=c.id
  WHERE en.account_id=a.id AND en.product_code='outcome_intelligence' AND en.enabled AND pr.enabled AND pr.runtime_ready
  AND en.valid_from<=clock_timestamp() AND en.valid_until>clock_timestamp() AND c.status='active'
  AND c.start_date<=(clock_timestamp() AT TIME ZONE 'UTC')::date AND c.end_date>=(clock_timestamp() AT TIME ZONE 'UTC')::date AND l.status='active' AND l.access_start<=(clock_timestamp() AT TIME ZONE 'UTC')::date AND l.access_end>=(clock_timestamp() AT TIME ZONE 'UTC')::date));
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_outcome_review_access(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_outcome_review_access(uuid,uuid,boolean) TO service_role;

-- Hash the immutable receipt set plus monotonic authority inputs. A receipt
-- arriving later, policy/membership change or restoration requires fresh review.
CREATE FUNCTION public.enterprise_api_outcome_review_inputs(p_permit uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE ep public.enterprise_api_execution_permits%ROWTYPE; d uuid; org uuid; ids uuid[]; eligible uuid[]; required int; inputs jsonb; candidates jsonb;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL;END IF;
 SELECT * INTO ep FROM public.enterprise_api_execution_permits WHERE id=p_permit;
 IF NOT FOUND OR public.enterprise_api_execution_outcome_summary(p_permit)->>'reconciliation_status' IS DISTINCT FROM 'disputed' THEN RETURN NULL;END IF;
 SELECT r.decision_id,a.organization_id INTO d,org FROM public.enterprise_api_action_requests r JOIN public.enterprise_accounts a ON a.id=ep.account_id WHERE r.id=ep.authorization_id;
 IF org IS NULL THEN RETURN NULL;END IF;
 ids:=public.enterprise_api_bound_designated_reviewers(ep.authorization_id);
 SELECT greatest(coalesce((b.result->>'required_approver_count')::int,0),cardinality(ids),1) INTO required FROM public.enterprise_api_action_policy_bindings b WHERE b.authorization_id=ep.authorization_id;
 SELECT coalesce(array_agg(x ORDER BY x),'{}'::uuid[]) INTO eligible FROM unnest(ids) t(x) WHERE public.enterprise_api_outcome_review_access(p_permit,x,true);
 SELECT coalesce(jsonb_agg(jsonb_build_object('receipt_id',o.id,'reporter_kind',o.reporter_kind,'outcome',o.outcome,'result_digest',o.result_digest,'observed_at',o.observed_at,'source_reference',o.observation->>'source_reference') ORDER BY o.id),'[]'::jsonb) INTO candidates FROM public.enterprise_api_execution_outcomes o WHERE o.permit_id=p_permit;
 inputs:=jsonb_build_object('permit_id',p_permit,'authorization_id',ep.authorization_id,'binding_digest',ep.binding_digest,'candidates',candidates,'required',required,'designated_ids',to_jsonb(ids),'eligible_ids',to_jsonb(eligible),
 'revisions',public.enterprise_api_input_revision_snapshot(d,org,ep.account_id,ep.authorization_id),'outcome_product_revision',coalesce((SELECT revision FROM public.enterprise_api_input_revisions WHERE scope='product' AND scope_id='outcome_intelligence'),0));
 RETURN inputs||jsonb_build_object('review_digest',encode(sha256(convert_to(inputs::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_outcome_review_inputs(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_outcome_review_inputs(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_outcome_review_summary(p_permit uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE inputs jsonb; h text; n int; historical int; required int; eligible int; unresolved int; distinct_results int; state text; outcome text; result text;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL;END IF;
 inputs:=public.enterprise_api_outcome_review_inputs(p_permit);IF inputs IS NULL THEN RETURN NULL;END IF;
 h:=inputs->>'review_digest';required:=(inputs->>'required')::int;eligible:=jsonb_array_length(inputs->'eligible_ids');
 SELECT count(*) FILTER(WHERE review_digest=h),count(*) FILTER(WHERE review_digest<>h),
 count(*) FILTER(WHERE review_digest=h AND selected_receipt_id IS NULL),
 count(DISTINCT (selected_outcome,selected_result_digest)) FILTER(WHERE review_digest=h AND selected_receipt_id IS NOT NULL)
 INTO n,historical,unresolved,distinct_results FROM public.enterprise_api_execution_outcome_reviews WHERE permit_id=p_permit;
 state:=CASE WHEN eligible<required OR required>100 THEN 'authority_unavailable'
 WHEN unresolved>0 AND distinct_results>0 OR distinct_results>1 THEN 'human_disagreement'
 WHEN n<required AND n=0 AND historical>0 THEN 'stale'
 WHEN n<required THEN 'pending_review'
 WHEN unresolved>0 THEN 'human_unresolved'
 WHEN distinct_results=1 THEN 'human_determination_recorded'
 ELSE 'human_unresolved' END;
 IF state='human_determination_recorded' THEN SELECT selected_outcome,selected_result_digest INTO outcome,result FROM public.enterprise_api_execution_outcome_reviews WHERE permit_id=p_permit AND review_digest=h AND selected_receipt_id IS NOT NULL LIMIT 1;END IF;
 RETURN jsonb_build_object('status',state,'review_digest',h,'required_review_count',required,'current_review_count',n,'historical_review_count',historical,'eligible_review_count',eligible,
 'determined_outcome',outcome,'determined_result_digest',result,'verification_level','human_determination_only','execution_allowed',false);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_outcome_review_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_outcome_review_summary(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_record_outcome_review(p_actor uuid,p_permit uuid,p_review_digest text,p_selected_receipt uuid,p_rationale text,p_evidence_reference text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE ep public.enterprise_api_execution_permits%ROWTYPE; s jsonb; inputs jsonb; o public.enterprise_api_execution_outcomes%ROWTYPE; rid uuid; d uuid;
BEGIN
 IF current_user<>'service_role' OR p_actor IS NULL OR p_permit IS NULL THEN RETURN NULL;END IF;
 IF p_review_digest IS NULL OR p_review_digest !~ '^[0-9a-f]{64}$' OR p_rationale IS NULL OR length(btrim(p_rationale)) NOT BETWEEN 1 AND 2000 OR p_evidence_reference IS NULL OR length(btrim(p_evidence_reference)) NOT BETWEEN 1 AND 500 THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false);END IF;
 IF NOT public.enterprise_api_outcome_review_access(p_permit,p_actor,true) THEN RETURN NULL;END IF;
 SELECT * INTO ep FROM public.enterprise_api_execution_permits WHERE id=p_permit;
 -- Same lock as receipt reporting and shared governance revision locks.
 IF NOT public.enterprise_api_lock_runtime_inputs(ep.authorization_id) THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false);END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('product:outcome_intelligence',913761));
 IF NOT public.enterprise_api_outcome_review_access(p_permit,p_actor,true) THEN RETURN NULL;END IF;
 inputs:=public.enterprise_api_outcome_review_inputs(p_permit);
 IF inputs IS NULL OR inputs->>'review_digest' IS DISTINCT FROM p_review_digest THEN RETURN jsonb_build_object('status','stale','execution_allowed',false);END IF;
 s:=public.enterprise_api_outcome_review_summary(p_permit);
 IF s->>'status'='authority_unavailable' THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false);END IF;
 IF NOT (inputs->'eligible_ids' ? p_actor::text) THEN RETURN NULL;END IF;
 IF p_selected_receipt IS NOT NULL THEN
  SELECT * INTO o FROM public.enterprise_api_execution_outcomes WHERE id=p_selected_receipt AND permit_id=p_permit AND outcome IN ('succeeded','failed');
  IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false);END IF;
 END IF;
 INSERT INTO public.enterprise_api_execution_outcome_reviews(permit_id,reviewer_id,review_digest,selected_receipt_id,selected_outcome,selected_result_digest,rationale,evidence_reference)
 VALUES(p_permit,p_actor,p_review_digest,p_selected_receipt,o.outcome,o.result_digest,btrim(p_rationale),btrim(p_evidence_reference))
 ON CONFLICT(permit_id,review_digest,reviewer_id) DO NOTHING RETURNING id INTO rid;
 IF rid IS NULL THEN RETURN jsonb_build_object('status','duplicate','execution_allowed',false);END IF;
 SELECT decision_id INTO d FROM public.enterprise_api_action_requests WHERE id=ep.authorization_id;
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(d,'team_note','user',p_actor::text,jsonb_build_object('action','api_execution_outcome_human_review','permit_id',p_permit,'authorization_id',ep.authorization_id,'review_id',rid,'review_digest',p_review_digest,'selected_receipt_id',p_selected_receipt,'account_id',ep.account_id,'execution_allowed',false));
 RETURN jsonb_build_object('status','recorded','review_id',rid,'execution_allowed',false,'human_resolution',public.enterprise_api_outcome_review_summary(p_permit));
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_outcome_review(uuid,uuid,text,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_record_outcome_review(uuid,uuid,text,uuid,text,text) TO service_role;

CREATE FUNCTION public.enterprise_api_list_outcome_reviews(p_actor uuid,p_organization uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE x record; inputs jsonb;s jsonb; own jsonb;items jsonb:='[]';n int:=0;more boolean:=false;
BEGIN
 IF current_user<>'service_role' OR p_actor IS NULL THEN RETURN NULL;END IF;
 IF p_organization IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=p_organization AND user_id=p_actor AND role IN ('owner','admin')) THEN RETURN NULL;END IF;
 FOR x IN SELECT ep.id,ep.authorization_id,r.decision_id,w.name,g.agent_name,t.recorded_at
 FROM public.enterprise_api_execution_permits ep JOIN public.enterprise_api_execution_permit_terminals t ON t.permit_id=ep.id AND t.status='consumed'
 JOIN public.enterprise_accounts a ON a.id=ep.account_id JOIN public.enterprise_api_action_requests r ON r.id=ep.authorization_id
 JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id JOIN public.workspaces w ON w.id=r.decision_id
 WHERE (CASE WHEN p_organization IS NOT NULL THEN a.organization_id=p_organization AND public.enterprise_api_outcome_review_access(ep.id,p_actor,false) ELSE public.enterprise_api_outcome_review_access(ep.id,p_actor,true) END)
 AND public.enterprise_api_execution_outcome_summary(ep.id)->>'reconciliation_status'='disputed'
 ORDER BY t.recorded_at DESC,ep.id LIMIT 51
 LOOP
  n:=n+1;IF n=51 THEN more:=true;EXIT;END IF;
  inputs:=public.enterprise_api_outcome_review_inputs(x.id);s:=public.enterprise_api_outcome_review_summary(x.id);
  SELECT jsonb_build_object('review_id',h.id,'selected_receipt_id',h.selected_receipt_id,'recorded_at',h.created_at) INTO own FROM public.enterprise_api_execution_outcome_reviews h
  WHERE h.permit_id=x.id AND h.review_digest=inputs->>'review_digest' AND h.reviewer_id=p_actor;
  items:=items||jsonb_build_object('permit_id',x.id,'authorization_id',x.authorization_id,'decision_id',x.decision_id,'decision_title',x.name,'agent_name',x.agent_name,
   'review_digest',inputs->>'review_digest','candidates',inputs->'candidates','human_resolution',s,'own_review',own,
   'can_review',own IS NULL AND s->>'status'<>'authority_unavailable' AND public.enterprise_api_outcome_review_access(x.id,p_actor,true));
 END LOOP;
 RETURN jsonb_build_object('status','ok','reviews',items,'truncated',more,'execution_allowed',false);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_list_outcome_reviews(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_list_outcome_reviews(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.enterprise_api_execution_outcome_projection(p_digest text,p_decision uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; result jsonb;
BEGIN
 IF current_user<>'service_role' OR p_decision IS NULL OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 25 THEN RETURN NULL; END IF;
 SELECT z.account_id INTO a FROM public.enterprise_api_authorize(p_digest,'outcome_intelligence') z JOIN public.enterprise_accounts ac ON ac.id=z.account_id
 JOIN public.workspaces w ON w.id=p_decision AND w.organization_id=ac.organization_id AND w.api_origin_account_id=ac.id AND w.source='api' AND NOT coalesce(w.is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(x.row ORDER BY x.recorded_at DESC,x.pid),'[]'::jsonb) INTO result FROM (
  SELECT p.id pid,t.recorded_at,jsonb_build_object('permit_id',p.id,'authorization_id',p.authorization_id,'binding_digest',p.binding_digest,
   'action_digest',r.proposed_action->>'action_digest','consumed_at',t.recorded_at,'permit_expires_at',p.expires_at)||public.enterprise_api_execution_outcome_summary(p.id)||CASE WHEN public.enterprise_api_execution_outcome_summary(p.id)->>'reconciliation_status'='disputed' THEN jsonb_build_object('human_resolution',public.enterprise_api_outcome_review_summary(p.id)) ELSE '{}'::jsonb END AS row
  FROM public.enterprise_api_execution_permits p JOIN public.enterprise_api_execution_permit_terminals t ON t.permit_id=p.id AND t.status='consumed'
  JOIN public.enterprise_api_action_requests r ON r.id=p.authorization_id WHERE p.account_id=a AND r.decision_id=p_decision
  ORDER BY t.recorded_at DESC,p.id OFFSET p_offset LIMIT p_limit
 ) x;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_execution_outcome_projection(text,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_execution_outcome_projection(text,uuid,integer,integer) TO service_role;

