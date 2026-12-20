-- Candidate only. Install after the decision lifecycle and read projections.
-- The Edge supplies runtime-enabled sections, not customer-selected scopes;
-- SQL independently checks every product against the active credential.
-- No subsequent AI job, authorization or business action is initiated here.
CREATE FUNCTION public.enterprise_api_read_automatic_decision(p_digest text,p_request uuid,p_decision uuid,p_runtime_sections text[],p_offset integer,p_limit integer,p_allow_governance_analysis boolean,p_execution_outcomes_enabled boolean DEFAULT false,p_quick_enabled boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE
 all_sections constant text[]:=ARRAY['analysis','decision_trail','decision_replay','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','evidence_verification','outcome_intelligence','reported_outcomes','pattern_intelligence','governance_report'];
 a uuid; k uuid; w public.workspaces%ROWTYPE; linked boolean; quick_linked boolean; workflow jsonb; section text; product text;
 r jsonb; base jsonb; execution_outcomes jsonb; sections jsonb:='{}'; selected text[]:='{}'; omitted text[]:='{}'; failure text;
BEGIN
 IF current_user<>'service_role' OR (p_request IS NULL)=(p_decision IS NULL) OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 25 OR p_runtime_sections IS NULL
 OR cardinality(p_runtime_sections)>cardinality(all_sections)
 OR EXISTS(SELECT 1 FROM unnest(p_runtime_sections) t(s) WHERE s IS NULL OR NOT s=ANY(all_sections))
 OR (SELECT count(DISTINCT s) FROM unnest(p_runtime_sections) t(s))<>cardinality(p_runtime_sections)
 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT z.account_id,z.key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'decision_ledger') z;
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- Auto mode only exposes records created by the owning API account. Legacy
 -- explicit section readers for existing app decisions remain unchanged.
 SELECT ws.* INTO w FROM public.workspaces ws JOIN public.enterprise_accounts e ON e.id=a AND e.organization_id=ws.organization_id
 WHERE ws.source='api' AND ws.api_origin_account_id=a AND NOT coalesce(ws.is_encrypted,true)
 AND CASE WHEN p_request IS NOT NULL THEN ws.api_registration_request_id=p_request ELSE ws.id=p_decision END FOR SHARE OF ws,e;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT EXISTS(SELECT 1 FROM public.enterprise_api_war_room_sessions q WHERE q.account_id=a AND q.decision_id=w.id AND q.request_id=w.api_registration_request_id AND q.decision_link_requested) INTO linked;
 SELECT EXISTS(SELECT 1 FROM public.enterprise_api_quick_analysis_jobs q WHERE q.account_id=a AND q.decision_id=w.id AND q.request_id=w.api_registration_request_id) INTO quick_linked;
 IF linked AND quick_linked THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 IF quick_linked THEN
  IF p_quick_enabled IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  workflow:=public.enterprise_api_read_quick_decision(p_digest,w.api_registration_request_id);
  IF workflow IS NULL THEN RETURN NULL; END IF;
  IF workflow->>'status'='running' THEN RETURN workflow||jsonb_build_object('response_mode','automatic'); END IF;
  IF workflow->>'status' NOT IN ('completed','failed') THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 ELSIF linked THEN
  -- Never silently downgrade an already governed request when its mandatory
  -- scopes or runtime gates are no longer active.
  IF NOT 'analysis'=ANY(p_runtime_sections) THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  workflow:=public.enterprise_api_read_decision_analysis(p_digest,w.api_registration_request_id);
  IF workflow IS NULL THEN RETURN NULL; END IF;
  IF workflow->>'workflow'='governance' AND p_allow_governance_analysis IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  IF workflow->>'status'='running' THEN
   RETURN workflow||jsonb_build_object('response_mode','automatic','execution_allowed',false);
  END IF;
  IF workflow->>'status' NOT IN ('completed','failed') THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 END IF;
 FOREACH section IN ARRAY all_sections LOOP
  product:=CASE section WHEN 'analysis' THEN CASE WHEN quick_linked THEN 'quick_analysis' ELSE 'war_room' END WHEN 'reported_outcomes' THEN 'outcome_intelligence' ELSE section END;
  IF (CASE WHEN section='analysis' AND quick_linked THEN p_quick_enabled IS TRUE ELSE section=ANY(p_runtime_sections) END) AND EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,product) z WHERE z.account_id=a AND z.key_id=k) THEN
   selected:=array_append(selected,section);
  ELSE omitted:=array_append(omitted,section); END IF;
 END LOOP;
 IF (linked OR quick_linked) AND NOT 'analysis'=ANY(selected) THEN RETURN NULL; END IF;
 BEGIN
  base:=public.enterprise_api_get_decision(p_digest,w.id);
  IF base->>'status' IS DISTINCT FROM 'ok' THEN failure:=coalesce(base->>'status','not_found'); RAISE SQLSTATE 'PD013'; END IF;
  FOR section IN SELECT s FROM unnest(selected) t(s) ORDER BY s LOOP
   IF section='analysis' THEN
    IF quick_linked THEN
     r:=public.enterprise_api_read_quick_decision(p_digest,w.api_registration_request_id);
     IF r IS NULL OR r->>'status' NOT IN ('completed','failed') THEN failure:='unavailable';RAISE SQLSTATE 'PD013'; END IF;
    ELSIF linked THEN
     -- Refresh after the earlier non-metered progress read.
     r:=public.enterprise_api_read_decision_analysis(p_digest,w.api_registration_request_id);
     IF r IS NULL OR (r->>'workflow'='governance' AND p_allow_governance_analysis IS DISTINCT FROM true) OR r->>'status' NOT IN ('completed','failed') THEN failure:='unavailable'; RAISE SQLSTATE 'PD013'; END IF;
    ELSE r:=jsonb_build_object('status','not_available'); END IF;
   ELSIF section='reported_outcomes' THEN
    r:=public.enterprise_api_read_reported_outcomes(p_digest,w.id,p_offset,p_limit);
   ELSIF section IN ('decision_trail','decision_replay') THEN
    r:=public.enterprise_api_read_decision_history(p_digest,w.id,section,p_offset,p_limit);
   ELSE
    r:=public.enterprise_api_read_governance(p_digest,w.id,section,p_offset,p_limit);
   END IF;
   IF section='outcome_intelligence' AND r->>'status'='ok' AND p_execution_outcomes_enabled IS TRUE THEN
    execution_outcomes:=public.enterprise_api_execution_outcome_projection(p_digest,w.id,p_offset,p_limit);
    IF execution_outcomes IS NULL THEN failure:='unavailable';RAISE SQLSTATE 'PD013'; END IF;
    r:=jsonb_set(r,'{data,execution_outcomes}',execution_outcomes);
   END IF;
   IF section<>'analysis' AND r->>'status' IS DISTINCT FROM 'ok' THEN
    failure:=coalesce(r->>'status','not_found'); RAISE SQLSTATE 'PD013';
   END IF;
   sections:=sections||jsonb_build_object(section,r);
  END LOOP;
  -- Selected section reads are atomic (including quota reservations). A
  -- metering error returns no partial record. Outcome Intelligence's reviewed
  -- and customer-reported collections are separate metered projections.
  RETURN jsonb_build_object('status','ok','response_mode','automatic','decision_id',w.id,'request_id',w.api_registration_request_id,
   'decision',base,'sections',sections,'coverage',jsonb_build_object('included',to_jsonb(selected),'not_included',to_jsonb(omitted)),
   'analysis_status',coalesce(sections->'analysis'->>'status','not_included'),'offset',p_offset,'limit',p_limit,'authorization_status','not_evaluated',
   'execution_allowed',false,'retrieved_at',now());
 EXCEPTION WHEN SQLSTATE 'PD013' THEN
  IF failure IN ('not_found','unauthorized') THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('status',failure);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_automatic_decision(text,uuid,uuid,text[],integer,integer,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_automatic_decision(text,uuid,uuid,text[],integer,integer,boolean,boolean,boolean) TO service_role;
