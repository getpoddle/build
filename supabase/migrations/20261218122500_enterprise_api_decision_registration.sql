-- API-only canonical registration. Existing human-owned records remain unchanged.
ALTER TABLE public.workspaces
 ADD COLUMN api_origin_account_id uuid REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 ADD COLUMN api_registration_request_id uuid,
 ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.workspaces DROP CONSTRAINT workspaces_source_check;
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_source_check CHECK(source IN ('app','slack','api'));
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_api_principal_check CHECK (
 (source='api' AND owner_id IS NULL AND organization_id IS NOT NULL AND api_origin_account_id IS NOT NULL AND api_registration_request_id IS NOT NULL AND NOT is_public AND NOT is_encrypted)
 OR (source<>'api' AND owner_id IS NOT NULL AND api_origin_account_id IS NULL AND api_registration_request_id IS NULL)
);
CREATE UNIQUE INDEX workspaces_api_registration_request_idx ON public.workspaces(api_origin_account_id,api_registration_request_id) WHERE source='api';
ALTER TABLE public.workspace_creation_log ADD COLUMN api_origin_account_id uuid REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT, ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.workspace_creation_log ADD CONSTRAINT workspace_creation_log_principal_check CHECK ((owner_id IS NOT NULL AND api_origin_account_id IS NULL) OR (owner_id IS NULL AND api_origin_account_id IS NOT NULL));
CREATE OR REPLACE FUNCTION public.guard_workspace_organization()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
v_actor uuid;
v_role text;
BEGIN
IF TG_OP = 'UPDATE' THEN
IF NEW.api_origin_account_id IS DISTINCT FROM OLD.api_origin_account_id
 OR NEW.api_registration_request_id IS DISTINCT FROM OLD.api_registration_request_id
 OR (NEW.source='api') IS DISTINCT FROM (OLD.source='api') THEN
 RAISE EXCEPTION 'API registration provenance is immutable' USING ERRCODE='42501';
END IF;
IF OLD.source='api' AND NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
 RAISE EXCEPTION 'API decision ownership assignment requires a governed adoption workflow' USING ERRCODE='42501';
END IF;
IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
RAISE EXCEPTION
'Organization affiliation changes require an authorized transfer workflow'
USING ERRCODE = '42501';
END IF;

RETURN NEW;
END IF;

IF NEW.source='api' THEN
 IF current_user <> 'service_role' OR NEW.owner_id IS NOT NULL OR NEW.organization_id IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_accounts a WHERE a.id=NEW.api_origin_account_id AND a.organization_id=NEW.organization_id AND a.status='active') THEN
 RAISE EXCEPTION 'Unauthorized API registration' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END IF;

IF NEW.organization_id IS NULL THEN
RETURN NEW;
END IF;

IF current_user = 'service_role' THEN
v_actor := NEW.owner_id;
ELSE
v_actor := auth.uid();
END IF;

IF v_actor IS NULL
OR NEW.owner_id IS DISTINCT FROM v_actor THEN
RAISE EXCEPTION 'Unauthorized organization registration'
USING ERRCODE = '42501';
END IF;

v_role := public.get_organization_role(
NEW.organization_id,
v_actor
);

IF v_role IS NULL
OR v_role NOT IN ('owner', 'admin', 'member') THEN
RAISE EXCEPTION 'Organization membership is required'
USING ERRCODE = '42501';
END IF;

RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.log_workspace_creation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
INSERT INTO workspace_creation_log(workspace_id, owner_id, workspace_name, created_at, api_origin_account_id)
VALUES (NEW.id, NEW.owner_id, NEW.name, NEW.created_at, NEW.api_origin_account_id);
RETURN NEW;
END;
$function$
;

-- Return a canonical, advisory record, not an approval or a user identity.
CREATE FUNCTION public.enterprise_api_register_decision(p_digest text,p_request uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_account uuid; v_key uuid; v_org uuid; v_decision uuid; v_slot jsonb; r jsonb;
BEGIN
 IF current_user <> 'service_role' OR p_request IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object'
 OR (p_input-'title'-'description'-'category'-'source_system'-'external_reference')<>'{}'::jsonb
 OR jsonb_typeof(p_input->'title') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'title')) NOT BETWEEN 1 AND 200
 OR jsonb_typeof(p_input->'description') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'description')) NOT BETWEEN 1 AND 12000
 OR (p_input?'category' AND (jsonb_typeof(p_input->'category') IS DISTINCT FROM 'string' OR p_input->>'category' NOT IN ('strategic','operational','people','financial','product','other')))
 OR (p_input?'source_system' AND (jsonb_typeof(p_input->'source_system') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'source_system')) NOT BETWEEN 1 AND 200))
 OR (p_input?'external_reference' AND (jsonb_typeof(p_input->'external_reference') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'external_reference')) NOT BETWEEN 1 AND 500))
 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT a.account_id,a.key_id,e.organization_id INTO v_account,v_key,v_org FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id WHERE e.organization_id IS NOT NULL FOR SHARE OF e;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ent_ws_'||v_org::text));
 IF EXISTS(SELECT 1 FROM public.enterprise_api_requests WHERE account_id=v_account AND product_code='decision_ledger' AND request_id=p_request) THEN RETURN jsonb_build_object('status','duplicate'); END IF;
 v_slot:=public.enterprise_check_workspace_slot(v_org);
 IF v_slot->>'allowed' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('status','capacity_unavailable'); END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'decision_ledger',p_request);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM v_account OR (r->>'key_id')::uuid IS DISTINCT FROM v_key THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 INSERT INTO public.workspaces(name,description,decision_category,source,owner_id,organization_id,api_origin_account_id,api_registration_request_id,workspace_type,is_encrypted,is_public,plan,subscription_status,decision_origin,decision_source_system,decision_external_reference)
 VALUES(btrim(p_input->>'title'),btrim(p_input->>'description'),coalesce(p_input->>'category','other'),'api',NULL,v_org,v_account,p_request,'private',false,false,'enterprise','active','other',nullif(btrim(p_input->>'source_system'),''),nullif(btrim(p_input->>'external_reference'),''))
 RETURNING id INTO v_decision;
 INSERT INTO public.decision_lifecycles(workspace_id,status) VALUES(v_decision,'draft');
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(v_decision,'decision_created','system','enterprise_api',jsonb_build_object('source','enterprise_api','account_id',v_account,'credential_id',v_key,'request_id',p_request,'organization_id',v_org,'question',btrim(p_input->>'title'),'description',btrim(p_input->>'description'),'attribution','organization_credential','authorization_status','not_evaluated'));
 RETURN jsonb_build_object('status','created','decision_id',v_decision,'decision_status','exploring','lifecycle_status','draft','authorization_status','not_evaluated');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_register_decision(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_register_decision(text,uuid,jsonb) TO service_role;

CREATE FUNCTION public.enterprise_api_get_decision(p_digest text,p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_account uuid; v_org uuid; r jsonb; v_result jsonb;
BEGIN
 IF current_user <> 'service_role' OR p_decision IS NULL THEN RETURN NULL; END IF;
 SELECT a.account_id,e.organization_id INTO v_account,v_org FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id WHERE e.organization_id IS NOT NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'decision_ledger',gen_random_uuid());
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM v_account THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 SELECT jsonb_build_object('status','ok','decision_id',w.id,'title',w.name,'description',w.description,'category',w.decision_category,'decision_status',w.decision_status,'source',w.source,'source_system',w.decision_source_system,'external_reference',w.decision_external_reference,'owner_kind',CASE WHEN w.source='api' THEN 'organization' ELSE 'human' END,'lifecycle_status',l.status,'created_at',w.created_at)
 INTO v_result FROM public.workspaces w LEFT JOIN public.decision_lifecycles l ON l.workspace_id=w.id WHERE w.id=p_decision AND w.organization_id=v_org AND NOT coalesce(w.is_encrypted,true);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_get_decision(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_get_decision(text,uuid) TO service_role;

-- Phase 2: one atomic request registers a decision and enqueues linked analysis.
-- Both product quotas are reserved by the existing RPCs. An enqueue rejection
-- rolls back the registration and its quota, audit, and workspace slot usage.
CREATE FUNCTION public.enterprise_api_start_decision_analysis(p_digest text,p_request uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE r jsonb; q jsonb; d uuid;
BEGIN
 IF current_user <> 'service_role' OR p_request IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') l JOIN public.enterprise_api_authorize(p_digest,'war_room') a ON a.account_id=l.account_id AND a.key_id=l.key_id) THEN
 RETURN jsonb_build_object('status','unauthorized'); END IF;
 BEGIN
  r:=public.enterprise_api_register_decision(p_digest,p_request,p_input);
  IF r->>'status' IS DISTINCT FROM 'created' THEN RETURN r; END IF;
  d:=(r->>'decision_id')::uuid;
  q:=public.enterprise_api_enqueue_linked_war_room(p_digest,p_request,jsonb_build_object('question',p_input->>'title','context',p_input->>'description'),d);
  IF q->>'status' IS DISTINCT FROM 'accepted' THEN RAISE SQLSTATE 'PD001' USING MESSAGE='Analysis reservation rejected'; END IF;
  RETURN jsonb_build_object('status','running','decision_id',d,'session_id',q->>'session_id','request_id',p_request,'workflow','analysis','authorization_status','not_evaluated');
 EXCEPTION WHEN SQLSTATE 'PD001' THEN
  RETURN jsonb_build_object('status',coalesce(q->>'status','unavailable'));
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_start_decision_analysis(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_start_decision_analysis(text,uuid,jsonb) TO service_role;

ALTER TABLE public.enterprise_api_war_room_sessions ADD COLUMN governance_preflight jsonb;

-- Read-only recovery after a network failure. The request ID is scoped to the
-- authorized account; both scopes and current commercial access are required.
-- Uses existing War Room session-read semantics (no additional AI execution).
CREATE FUNCTION public.enterprise_api_read_decision_analysis(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('status',s.status,'decision_id',w.id,'session_id',s.id,'request_id',p_request,
 'workflow',CASE WHEN s.governance_preflight IS NULL THEN 'analysis' ELSE 'governance' END,'authorization_status','not_evaluated','result',s.result,'governance_preflight',s.governance_preflight,
 'analysis_recorded',EXISTS(SELECT 1 FROM public.decision_events ev WHERE ev.workspace_id=w.id AND ev.event_type='agent_analysis' AND ev.payload->>'session_id'=s.id::text),
 'created_at',s.created_at,'completed_at',s.completed_at)
 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') l
 JOIN public.enterprise_api_authorize(p_digest,'war_room') a ON a.account_id=l.account_id AND a.key_id=l.key_id
 JOIN public.enterprise_accounts e ON e.id=l.account_id
 JOIN public.workspaces w ON w.api_origin_account_id=e.id AND w.api_registration_request_id=p_request AND w.organization_id=e.organization_id AND w.source='api'
 JOIN public.enterprise_api_war_room_sessions s ON s.account_id=e.id AND s.decision_id=w.id AND s.request_id=p_request AND s.decision_link_requested
 WHERE current_user='service_role' AND NOT coalesce(w.is_encrypted,true)
 AND (s.governance_preflight IS NULL OR NOT EXISTS(SELECT 1 FROM unnest(ARRAY['decision_assurance','delegation_of_authority','evidence_identification']) AS p(product) WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,p.product) z WHERE z.account_id=a.account_id AND z.key_id=a.key_id)));
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_decision_analysis(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_decision_analysis(text,uuid) TO service_role;

-- Phase 3: an explicitly advisory governance preflight. Existing human policy
-- evaluation and bound approval-cycle semantics remain untouched.
-- Service-role-only helper evaluates recorded current policy requirements.
-- Missing financial/risk inputs never turn into an authorization.
CREATE FUNCTION public.enterprise_api_governance_preflight(p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE w public.workspaces%ROWTYPE; p record; checks jsonb:='[]'; blockers jsonb:='[]'; applied jsonb:='[]'; n int; total numeric; other int; sev int; unknown_sev int; risk jsonb; applies boolean; min_approvers int:=0; claim_count int; f_count int;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT * INTO w FROM public.workspaces WHERE id=p_decision AND source='api' AND NOT coalesce(is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*) INTO claim_count FROM public.decision_claims WHERE workspace_id=w.id;
 SELECT count(*) INTO f_count FROM public.decision_evidence_files WHERE workspace_id=w.id;
 SELECT risk_signals INTO risk FROM public.workspace_synthesis WHERE workspace_id=w.id ORDER BY generated_at DESC NULLS LAST,id DESC LIMIT 1;
 IF jsonb_typeof(risk)='array' THEN
 SELECT max(CASE r->>'severity' WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END),count(*) FILTER(WHERE coalesce(r->>'severity','') NOT IN ('low','medium','high','critical')) INTO sev,unknown_sev FROM jsonb_array_elements(risk) r;
 END IF;
 FOR p IN SELECT * FROM public.decision_governance_policies WHERE organization_id=w.organization_id AND is_active AND (cardinality(applicable_categories)=0 OR w.decision_category=ANY(applicable_categories)) ORDER BY id LOOP
  applies:=true;
  IF p.financial_threshold IS NOT NULL THEN
   SELECT count(*),coalesce(sum(amount) FILTER(WHERE upper(btrim(currency))=upper(btrim(p.financial_currency))),0),count(*) FILTER(WHERE upper(btrim(currency)) IS DISTINCT FROM upper(btrim(p.financial_currency)) OR currency IS NULL) INTO n,total,other FROM public.decision_financial_commitments WHERE workspace_id=w.id;
   IF n=0 OR other>0 OR p.financial_currency IS NULL THEN
    blockers:=blockers||jsonb_build_object('policy_id',p.id,'code',CASE WHEN n=0 THEN 'FINANCIAL_INFO_MISSING' ELSE 'CURRENCY_MISMATCH' END); CONTINUE;
   END IF;
   applies:=total>=p.financial_threshold;
  END IF;
  IF NOT applies THEN CONTINUE; END IF;
  IF p.risk_classification IS NOT NULL THEN
   IF sev IS NULL OR coalesce(unknown_sev,1)>0 OR p.risk_classification NOT IN ('low','medium','high','critical') THEN
    blockers:=blockers||jsonb_build_object('policy_id',p.id,'code','RISK_DATA_MISSING_OR_UNRELIABLE'); CONTINUE;
   END IF;
   IF sev < (CASE p.risk_classification WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 WHEN 'critical' THEN 4 END) THEN CONTINUE; END IF;
  END IF;
  applied:=applied||jsonb_build_object('policy_id',p.id,'name',p.name,'version_number',p.version_number);
  checks:=checks||jsonb_build_object('policy_id',p.id,'accountable_owner',CASE WHEN p.require_accountable_owner THEN EXISTS(SELECT 1 FROM public.domain_owners WHERE workspace_id=w.id AND category_key=w.decision_category AND owner_user_id IS NOT NULL) ELSE NULL END,
   'supporting_evidence',CASE WHEN p.require_supporting_evidence THEN f_count>0 ELSE NULL END,
   'outcome_commitment',CASE WHEN p.require_outcome_commitments THEN EXISTS(SELECT 1 FROM public.decision_outcome_plans WHERE workspace_id=w.id) ELSE NULL END,
   'risk_assessment',CASE WHEN p.require_risk_assessment THEN sev IS NOT NULL AND coalesce(unknown_sev,1)=0 ELSE NULL END);
  min_approvers:=greatest(min_approvers,p.min_independent_approvers);
  IF cardinality(p.designated_authorities)>0 THEN blockers:=blockers||jsonb_build_object('policy_id',p.id,'code','DESIGNATED_AUTHORITY_REVIEW_REQUIRED'); END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'accountable_owner'='false') THEN blockers:=blockers||jsonb_build_object('code','ACCOUNTABLE_OWNER_MISSING'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'supporting_evidence'='false') THEN blockers:=blockers||jsonb_build_object('code','EVIDENCE_MISSING'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'outcome_commitment'='false') THEN blockers:=blockers||jsonb_build_object('code','OUTCOME_COMMITMENTS_MISSING'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(checks) c WHERE c->>'risk_assessment'='false') THEN blockers:=blockers||jsonb_build_object('code','RISK_ASSESSMENT_MISSING'); END IF;
 IF min_approvers>0 THEN blockers:=blockers||jsonb_build_object('code','INDEPENDENT_APPROVAL_REQUIRED'); END IF;
 RETURN jsonb_build_object('status',CASE WHEN jsonb_array_length(blockers)>0 THEN 'review_required' WHEN jsonb_array_length(applied)=0 THEN 'no_applicable_policy' ELSE 'preflight_complete' END,
 'evaluated_at',now(),'evaluation_mode','draft_current_policy_preflight','applied_policies',applied,'requirements',checks,'blockers',blockers,'min_independent_approvers',min_approvers,'recorded_claim_count',claim_count,'supporting_file_count',f_count,'authorization_status','not_evaluated','advisory_only',true);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_governance_preflight(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_governance_preflight(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_start_governed_analysis(p_digest text,p_request uuid,p_input jsonb,p_evidence jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE r jsonb; q jsonb; a uuid; k uuid; d uuid; sid uuid; e jsonb; cid uuid; code text; snap jsonb; product text; analysis_context text;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF p_evidence IS NULL OR jsonb_typeof(p_evidence)<>'array' THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 IF jsonb_array_length(p_evidence)>5 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 analysis_context:=p_input->>'description';
 FOR e IN SELECT value FROM jsonb_array_elements(p_evidence) LOOP
  IF jsonb_typeof(e)<>'object' OR (e-'statement'-'source_reference')<>'{}'::jsonb OR jsonb_typeof(e->'statement') IS DISTINCT FROM 'string' OR length(btrim(e->>'statement')) NOT BETWEEN 1 AND 2000 OR (e?'source_reference' AND (jsonb_typeof(e->'source_reference') IS DISTINCT FROM 'string' OR length(btrim(e->>'source_reference')) NOT BETWEEN 1 AND 500)) THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
  analysis_context:=analysis_context||E'\n\nCustomer-provided unverified claim (not independently established): '||btrim(e->>'statement')||coalesce(E'\nSource reference: '||btrim(e->>'source_reference'),'');
 END LOOP;
 IF length(analysis_context)>12000 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT account_id,key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'decision_ledger');
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 FOREACH product IN ARRAY ARRAY['war_room','decision_assurance','delegation_of_authority','evidence_identification'] LOOP
  IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,product) z WHERE z.account_id=a AND z.key_id=k) THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 END LOOP;
 BEGIN
  r:=public.enterprise_api_start_decision_analysis(p_digest,p_request,p_input);
  IF r->>'status' IS DISTINCT FROM 'running' THEN RETURN r; END IF;
  d:=(r->>'decision_id')::uuid; sid:=(r->>'session_id')::uuid;
  UPDATE public.enterprise_api_war_room_jobs SET input=jsonb_build_object('question',p_input->>'title','context',analysis_context) WHERE session_id=sid AND account_id=a AND state='queued';
  IF NOT FOUND THEN RAISE EXCEPTION 'queue missing'; END IF;
  -- Same request UUID across products; all five quota reservations are atomic.
  FOREACH product IN ARRAY ARRAY['decision_assurance','delegation_of_authority','evidence_identification'] LOOP
   q:=public.enterprise_api_reserve_request(p_digest,product,p_request);
   IF q->>'status' IS DISTINCT FROM 'accepted' THEN RAISE SQLSTATE 'PD002' USING MESSAGE='Governance reservation rejected'; END IF;
   IF (q->>'account_id')::uuid IS DISTINCT FROM a OR (q->>'key_id')::uuid IS DISTINCT FROM k THEN RAISE EXCEPTION 'authorization changed'; END IF;
  END LOOP;
  FOR e IN SELECT value FROM jsonb_array_elements(p_evidence) LOOP
   cid:=gen_random_uuid(); code:='EXT-'||replace(cid::text,'-','');
   INSERT INTO public.decision_claims(id,workspace_id,claim_code,agent_role,agent_name,statement,claim_type,evidence_refs,assumptions,confidence,validity_period_days,evidence_classification,verification_status,source_reference,supporting_notes)
   VALUES(cid,d,code,'external','Enterprise API submission',btrim(e->>'statement'),'opinion','[]','[]',0,30,'unverified_claim','not_verified',nullif(btrim(e->>'source_reference'),''),'Customer-supplied statement. Confidence not assessed.');
   INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
   VALUES(d,'evidence_added','system','enterprise_api',jsonb_build_object('action','api_evidence_registered','account_id',a,'credential_id',k,'request_id',p_request,'claim_id',cid,'claim_code',code,'verification_status','not_verified'));
  END LOOP;
  snap:=public.enterprise_api_governance_preflight(d);
  IF snap IS NULL THEN RAISE EXCEPTION 'preflight unavailable'; END IF;
  UPDATE public.enterprise_api_war_room_sessions SET governance_preflight=snap WHERE id=sid AND account_id=a AND decision_id=d;
  IF NOT FOUND THEN RAISE EXCEPTION 'session missing'; END IF;
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(d,'team_note','system','enterprise_api:governance',jsonb_build_object('action','api_governance_preflight','account_id',a,'credential_id',k,'request_id',p_request,'preflight_status',snap->>'status','advisory_only',true));
  RETURN r||jsonb_build_object('workflow','governance','governance_preflight',snap);
 EXCEPTION WHEN SQLSTATE 'PD002' THEN
  RETURN jsonb_build_object('status',coalesce(q->>'status','unavailable'));
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_start_governed_analysis(text,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_start_governed_analysis(text,uuid,jsonb,jsonb) TO service_role;

-- Recheck all additional governance scopes before claiming integrated jobs.
CREATE OR REPLACE FUNCTION public.enterprise_api_claim_war_room_job()
 RETURNS SETOF enterprise_api_war_room_jobs
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 UPDATE public.enterprise_api_war_room_jobs j SET state='claimed',claimed_at=now(),claim_token=gen_random_uuid()
 WHERE j.session_id=(SELECT q.session_id FROM public.enterprise_api_war_room_jobs q JOIN public.enterprise_api_war_room_sessions s ON s.id=q.session_id AND s.account_id=q.account_id WHERE q.state='queued' AND s.status='running' AND EXISTS (SELECT 1 FROM public.enterprise_accounts e JOIN public.enterprise_api_entitlements en ON en.account_id=e.id AND en.product_code='war_room' JOIN public.enterprise_api_products p ON p.code='war_room' AND p.enabled AND p.runtime_ready JOIN public.enterprise_licences l ON l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id WHERE e.id=q.account_id AND e.status='active' AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date) AND EXISTS (SELECT 1 FROM public.enterprise_api_requests r JOIN public.enterprise_api_keys k ON k.id=r.key_id AND k.account_id=r.account_id CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'war_room') a WHERE r.account_id=q.account_id AND r.request_id=q.request_id AND r.product_code='war_room' AND a.account_id=q.account_id AND a.key_id=k.id AND (s.governance_preflight IS NULL OR NOT EXISTS(SELECT 1 FROM unnest(ARRAY['decision_assurance','delegation_of_authority','evidence_identification']) AS p(product) WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,p.product) z WHERE z.account_id=q.account_id AND z.key_id=k.id))) AND (NOT s.decision_link_requested OR EXISTS (SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,'decision_ledger') la JOIN public.enterprise_accounts e ON e.id=la.account_id JOIN public.workspaces w ON w.organization_id=e.organization_id AND w.id=s.decision_id WHERE la.account_id=q.account_id AND la.key_id=k.id AND NOT coalesce(w.is_encrypted,true)))) ORDER BY q.created_at,q.session_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
 RETURNING j.*;
$function$
;

-- Phase 4: external outcome observations are append-only audit events.
-- They are deliberately distinct from version-bound, human-reviewed outcomes.
CREATE FUNCTION public.enterprise_api_report_outcome(p_digest text,p_request uuid,p_decision uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; k uuid; d uuid; r jsonb; eid uuid;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_decision IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object' OR (p_input-'observation'-'lessons_learned'-'source_reference')<>'{}'::jsonb
 OR jsonb_typeof(p_input->'observation') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'observation')) NOT BETWEEN 1 AND 4000
 OR (p_input?'lessons_learned' AND (jsonb_typeof(p_input->'lessons_learned') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'lessons_learned')) NOT BETWEEN 1 AND 4000))
 OR (p_input?'source_reference' AND (jsonb_typeof(p_input->'source_reference') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'source_reference')) NOT BETWEEN 1 AND 500)) THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT z.account_id,z.key_id,w.id INTO a,k,d FROM public.enterprise_api_authorize(p_digest,'outcome_intelligence') z JOIN public.enterprise_accounts e ON e.id=z.account_id
 JOIN public.workspaces w ON w.organization_id=e.organization_id AND w.api_origin_account_id=e.id AND w.source='api' AND w.id=p_decision
 WHERE NOT coalesce(w.is_encrypted,true) FOR SHARE OF w,e;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'outcome_intelligence',p_request);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM a OR (r->>'key_id')::uuid IS DISTINCT FROM k THEN RAISE EXCEPTION 'authorization changed'; END IF;
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(d,'outcome_logged','system','enterprise_api',jsonb_build_object('action','api_outcome_observation','account_id',a,'credential_id',k,'request_id',p_request,'observation',btrim(p_input->>'observation'),'lessons_learned',nullif(btrim(p_input->>'lessons_learned'),''),'source_reference',nullif(btrim(p_input->>'source_reference'),''),'review_status','customer_reported_unverified','authorization_status','not_evaluated'))
 RETURNING id INTO eid;
 RETURN jsonb_build_object('status','recorded','decision_id',d,'report_id',eid,'request_id',p_request,'review_status','customer_reported_unverified');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_report_outcome(text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_report_outcome(text,uuid,uuid,jsonb) TO service_role;

CREATE FUNCTION public.enterprise_api_read_reported_outcomes(p_digest text,p_decision uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; k uuid; r jsonb; reports jsonb;
BEGIN
 IF current_user<>'service_role' OR p_decision IS NULL OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RETURN NULL; END IF;
 SELECT z.account_id,z.key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'outcome_intelligence') z JOIN public.enterprise_accounts e ON e.id=z.account_id
 JOIN public.workspaces w ON w.organization_id=e.organization_id AND w.api_origin_account_id=e.id AND w.source='api' AND w.id=p_decision WHERE NOT coalesce(w.is_encrypted,true) FOR SHARE OF w,e;
 IF NOT FOUND THEN RETURN NULL; END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'outcome_intelligence',gen_random_uuid());
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN jsonb_build_object('status',r->>'status'); END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM a OR (r->>'key_id')::uuid IS DISTINCT FROM k THEN RAISE EXCEPTION 'authorization changed'; END IF;
 SELECT coalesce(jsonb_agg(q.report ORDER BY q.created_at DESC,q.id),'[]'::jsonb) INTO reports FROM (
 SELECT id,created_at,jsonb_build_object('report_id',id,'request_id',payload->>'request_id','reported_at',created_at,'observation',payload->>'observation','lessons_learned',payload->>'lessons_learned','source_reference',payload->>'source_reference','review_status','customer_reported_unverified') report
 FROM public.decision_events WHERE workspace_id=p_decision AND actor_type='system' AND actor_id='enterprise_api' AND event_type='outcome_logged' AND payload->>'action'='api_outcome_observation' AND payload->>'account_id'=a::text
 ORDER BY created_at DESC,id OFFSET p_offset LIMIT p_limit) q;
 RETURN jsonb_build_object('status','ok','decision_id',p_decision,'offset',p_offset,'limit',p_limit,'reports',reports);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_reported_outcomes(text,uuid,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_reported_outcomes(text,uuid,integer,integer) TO service_role;

-- Credential self-inspection: no secret, other key, personal contact, billing,
-- or unlicensed product information is returned. Database authorization only;
-- the Edge runtime can additionally disable specific products.
CREATE OR REPLACE FUNCTION public.enterprise_api_read_access(p_digest text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('status','ok','account_id',e.id,'organization_name',e.legal_company_name,'credential_expires_at',k.expires_at,'usage_month',date_trunc('month',now() AT TIME ZONE 'UTC')::date,
 'capabilities',coalesce((SELECT jsonb_agg(jsonb_build_object('code',p.code,'name',p.display_name,'monthly_limit',en.monthly_limit,'consumed',coalesce(u.consumed,0),'remaining',greatest(en.monthly_limit-coalesce(u.consumed,0),0),'requests_per_minute',en.requests_per_minute,'valid_until',en.valid_until) ORDER BY p.display_name)
 FROM public.enterprise_api_key_scopes sc JOIN public.enterprise_api_products p ON p.code=sc.product_code JOIN public.enterprise_api_entitlements en ON en.account_id=sc.account_id AND en.product_code=sc.product_code
 CROSS JOIN LATERAL public.enterprise_api_authorize(p_digest,p.code) a
 LEFT JOIN public.enterprise_api_usage u ON u.account_id=a.account_id AND u.product_code=p.code AND u.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date
 WHERE sc.key_id=k.id AND sc.account_id=e.id AND a.account_id=e.id AND a.key_id=k.id),'[]'::jsonb))
 FROM public.enterprise_api_keys k JOIN public.enterprise_accounts e ON e.id=k.account_id
 WHERE current_user='service_role' AND k.key_digest=p_digest AND k.revoked_at IS NULL AND k.expires_at>now() AND e.status='active' AND e.organization_id IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes sc CROSS JOIN LATERAL public.enterprise_api_authorize(p_digest,sc.product_code) a WHERE sc.key_id=k.id AND a.key_id=k.id AND a.account_id=e.id);
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_access(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_access(text) TO service_role;

-- Integrated retrieval: one request, selected capability projections only.
-- Reuse the canonical, metered readers and roll back all reservations if any
-- requested section is unavailable. A status read never starts an AI job.
CREATE FUNCTION public.enterprise_api_read_decision_bundle(p_digest text,p_decision uuid,p_sections text[],p_offset integer,p_limit integer,p_allow_governance_analysis boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; k uuid; w public.workspaces%ROWTYPE; section text; product text; r jsonb; base jsonb; sections jsonb:='{}'; failure text;
BEGIN
 IF current_user<>'service_role' OR p_decision IS NULL OR p_sections IS NULL OR cardinality(p_sections) NOT BETWEEN 1 AND 6
 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 25
 OR EXISTS(SELECT 1 FROM unnest(p_sections) t(s) WHERE s IS NULL OR s NOT IN ('analysis','decision_trail','decision_replay','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','evidence_verification','outcome_intelligence','reported_outcomes','pattern_intelligence','governance_report'))
 OR (SELECT count(DISTINCT s) FROM unnest(p_sections) t(s))<>cardinality(p_sections) THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT z.account_id,z.key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'decision_ledger') z;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT ws.* INTO w FROM public.workspaces ws JOIN public.enterprise_accounts e ON e.organization_id=ws.organization_id AND e.id=a
 WHERE ws.id=p_decision AND NOT coalesce(ws.is_encrypted,true) FOR SHARE OF ws,e;
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- Pre-authorize every requested projection before incurring any usage.
 FOREACH section IN ARRAY p_sections LOOP
  product:=CASE section WHEN 'analysis' THEN 'war_room' WHEN 'reported_outcomes' THEN 'outcome_intelligence' ELSE section END;
  IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,product) z WHERE z.account_id=a AND z.key_id=k) THEN RETURN NULL; END IF;
  IF section='reported_outcomes' AND (w.source<>'api' OR w.api_origin_account_id IS DISTINCT FROM a) THEN RETURN NULL; END IF;
 END LOOP;
 BEGIN
  base:=public.enterprise_api_get_decision(p_digest,p_decision);
  IF base->>'status' IS DISTINCT FROM 'ok' THEN failure:=coalesce(base->>'status','not_found'); RAISE SQLSTATE 'PD003' USING MESSAGE='Bundle unavailable'; END IF;
  -- Stable order reduces contention between bundle requests.
  FOR section IN SELECT s FROM unnest(p_sections) t(s) ORDER BY s LOOP
   IF section='analysis' THEN
    IF w.source='api' AND w.api_origin_account_id=a AND EXISTS(SELECT 1 FROM public.enterprise_api_war_room_sessions q WHERE q.account_id=a AND q.decision_id=w.id AND q.request_id=w.api_registration_request_id AND q.decision_link_requested) THEN
     r:=public.enterprise_api_read_decision_analysis(p_digest,w.api_registration_request_id);
     IF r IS NULL THEN failure:='not_found'; RAISE SQLSTATE 'PD003' USING MESSAGE='Bundle unavailable'; END IF;
     IF r->>'workflow'='governance' AND p_allow_governance_analysis IS DISTINCT FROM true THEN failure:='unavailable'; RAISE SQLSTATE 'PD003' USING MESSAGE='Bundle unavailable'; END IF;
    ELSE r:=jsonb_build_object('status','not_available'); END IF;
   ELSIF section='reported_outcomes' THEN
    r:=public.enterprise_api_read_reported_outcomes(p_digest,p_decision,p_offset,p_limit);
   ELSIF section IN ('decision_trail','decision_replay') THEN
    r:=public.enterprise_api_read_decision_history(p_digest,p_decision,section,p_offset,p_limit);
   ELSE
    r:=public.enterprise_api_read_governance(p_digest,p_decision,section,p_offset,p_limit);
   END IF;
   IF section<>'analysis' AND r->>'status' IS DISTINCT FROM 'ok' THEN failure:=coalesce(r->>'status','not_found'); RAISE SQLSTATE 'PD003' USING MESSAGE='Bundle unavailable'; END IF;
   sections:=sections||jsonb_build_object(section,r);
  END LOOP;
  RETURN jsonb_build_object('status','ok','decision_id',p_decision,'decision',base,'sections',sections,'offset',p_offset,'limit',p_limit,'authorization_status','not_evaluated','retrieved_at',now());
 EXCEPTION WHEN SQLSTATE 'PD003' THEN
  IF failure='not_found' OR failure='unauthorized' THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('status',failure);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_decision_bundle(text,uuid,text[],integer,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_decision_bundle(text,uuid,text[],integer,integer,boolean) TO service_role;

-- The legacy session endpoint must not circumvent linked workflow scopes.
-- Unlinked War Room and synthesis sessions preserve their existing contract.
CREATE OR REPLACE FUNCTION public.enterprise_api_read_session(p_digest text,p_product text,p_session uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; k uuid; r jsonb;
BEGIN
 IF current_user<>'service_role' OR p_product IS NULL OR p_product NOT IN ('war_room','war_room_synthesis') OR p_session IS NULL THEN RETURN NULL; END IF;
 SELECT z.account_id,z.key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,p_product) z;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_product='war_room' THEN
  SELECT jsonb_build_object('session_id',s.id,'status',s.status,'result',s.result,'created_at',s.created_at,'completed_at',s.completed_at)
   || CASE WHEN s.decision_link_requested THEN jsonb_build_object('decision_id',s.decision_id,'workflow',CASE WHEN s.governance_preflight IS NULL THEN 'analysis' ELSE 'governance' END) ELSE '{}'::jsonb END
  INTO r FROM public.enterprise_api_war_room_sessions s
  WHERE s.account_id=a AND s.id=p_session
  AND (NOT s.decision_link_requested OR EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') z JOIN public.enterprise_accounts e ON e.id=z.account_id JOIN public.workspaces w ON w.id=s.decision_id AND w.organization_id=e.organization_id WHERE z.account_id=a AND z.key_id=k AND NOT coalesce(w.is_encrypted,true)))
  AND (s.governance_preflight IS NULL OR NOT EXISTS(SELECT 1 FROM unnest(ARRAY['decision_assurance','delegation_of_authority','evidence_identification']) t(product) WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,t.product) z WHERE z.account_id=a AND z.key_id=k)));
 ELSE
  SELECT jsonb_build_object('session_id',s.id,'status',s.status,'result',s.result,'created_at',s.created_at,'completed_at',s.completed_at)
  INTO r FROM public.enterprise_api_synthesis_sessions s WHERE s.account_id=a AND s.id=p_session;
 END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_session(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_session(text,text,uuid) TO service_role;

-- Recheck governed scopes at completion before publishing the decision audit event.
CREATE OR REPLACE FUNCTION public.enterprise_api_record_linked_war_room() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF NEW.decision_id IS NULL OR NEW.status <> 'completed' OR OLD.status = 'completed' OR NEW.result IS NULL THEN RETURN NEW; END IF;
 IF EXISTS (
  SELECT 1 FROM public.enterprise_accounts a
  JOIN public.workspaces w ON w.organization_id=a.organization_id AND w.id=NEW.decision_id
  JOIN public.enterprise_api_requests r ON r.account_id=a.id AND r.request_id=NEW.request_id AND r.product_code='war_room'
  JOIN public.enterprise_api_keys k ON k.account_id=a.id AND k.id=r.key_id
  CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'war_room') wa
  CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'decision_ledger') la
  WHERE a.id=NEW.account_id AND NOT coalesce(w.is_encrypted,true) AND wa.account_id=a.id AND wa.key_id=k.id AND la.account_id=a.id AND la.key_id=k.id
  AND (NEW.governance_preflight IS NULL OR NOT EXISTS(SELECT 1 FROM unnest(ARRAY['decision_assurance','delegation_of_authority','evidence_identification']) t(product) WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,t.product) z WHERE z.account_id=a.id AND z.key_id=k.id)))
 ) THEN
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(NEW.decision_id,'agent_analysis','agent','enterprise_api:war_room',
    jsonb_build_object('source','enterprise_api','session_id',NEW.id,'request_id',NEW.request_id,'analysis_type','war_room','executive_summary',NEW.result->'synthesis'->>'executive_summary','advisory_only',true));
 END IF;
 RETURN NEW;
END $$;

-- Phase 6: dedicated, explicitly provisioned agent identities and a fail-closed
-- pre-execution decision gate. A matching request is NOT an execution permit.
CREATE TABLE public.enterprise_api_agent_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 key_id uuid NOT NULL UNIQUE,
 agent_name text NOT NULL CHECK(length(btrim(agent_name)) BETWEEN 1 AND 100),
 action_code text NOT NULL CHECK(action_code ~ '^[a-z][a-z0-9_.-]{2,79}$'),
 category text NOT NULL CHECK(category IN ('strategic','operational','people','financial','product','other')),
 max_amount_minor bigint NOT NULL CHECK(max_amount_minor BETWEEN 0 AND 1000000000000),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 authority_reference text NOT NULL CHECK(length(btrim(authority_reference)) BETWEEN 1 AND 500),
 provisioned_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT
);
ALTER TABLE public.enterprise_api_agent_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_agent_grants FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_agent_grants TO service_role;
CREATE TABLE public.enterprise_api_action_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES public.enterprise_api_agent_grants(id) ON DELETE RESTRICT,
 decision_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 proposed_action jsonb NOT NULL,
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(agent_id,request_id)
);
ALTER TABLE public.enterprise_api_action_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_action_requests FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_action_requests TO service_role;

-- Uses the existing privileged contract-aware issuance path, with an explicit
-- auth.uid() admin guard and a transaction-bound immutable agent registration.
-- The recorded document reference is an attestation, not verified consent.
CREATE FUNCTION public.enterprise_api_issue_agent_key(p_account uuid,p_digest text,p_expires timestamptz,p_products text[],p_rotate uuid,p_agent jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor uuid:=auth.uid(); k uuid; a uuid; money numeric;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=actor) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_agent IS NULL OR jsonb_typeof(p_agent)<>'object'
 OR (p_agent-'agent_name'-'action_code'-'category'-'max_amount_minor'-'currency'-'authority_reference')<>'{}'::jsonb
 OR jsonb_typeof(p_agent->'agent_name') IS DISTINCT FROM 'string' OR length(btrim(p_agent->>'agent_name')) NOT BETWEEN 1 AND 100
 OR jsonb_typeof(p_agent->'action_code') IS DISTINCT FROM 'string' OR (p_agent->>'action_code') !~ '^[a-z][a-z0-9_.-]{2,79}$'
 OR jsonb_typeof(p_agent->'category') IS DISTINCT FROM 'string' OR (p_agent->>'category') NOT IN ('strategic','operational','people','financial','product','other')
 OR jsonb_typeof(p_agent->'currency') IS DISTINCT FROM 'string' OR (p_agent->>'currency') !~ '^[A-Z]{3}$'
 OR jsonb_typeof(p_agent->'authority_reference') IS DISTINCT FROM 'string' OR length(btrim(p_agent->>'authority_reference')) NOT BETWEEN 1 AND 500
 OR jsonb_typeof(p_agent->'max_amount_minor') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid agent parameters'; END IF;
 money:=(p_agent->>'max_amount_minor')::numeric;
 IF money<0 OR money>1000000000000 OR money<>trunc(money) OR p_products IS NULL OR NOT (p_products @> ARRAY['decision_ledger','decision_assurance','delegation_of_authority'])
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_accounts WHERE id=p_account AND organization_id IS NOT NULL AND status='active') THEN RAISE EXCEPTION 'Agent grant unavailable'; END IF;
 k:=public.enterprise_api_issue_key(p_account,p_digest,p_expires,p_products,p_rotate);
 INSERT INTO public.enterprise_api_agent_grants(account_id,key_id,agent_name,action_code,category,max_amount_minor,currency,authority_reference,provisioned_by)
 VALUES(p_account,k,btrim(p_agent->>'agent_name'),p_agent->>'action_code',p_agent->>'category',money::bigint,p_agent->>'currency',btrim(p_agent->>'authority_reference'),actor) RETURNING id INTO a;
 RETURN jsonb_build_object('id',k,'agent_id',a,'mode','review_required');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_issue_agent_key(uuid,text,timestamptz,text[],uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_issue_agent_key(uuid,text,timestamptz,text[],uuid,jsonb) TO authenticated;

-- Registered identity is derived from the credential, never supplied by caller.
CREATE FUNCTION public.enterprise_api_agent_profile(p_digest text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('agent_id',g.id,'agent_name',g.agent_name,'action_code',g.action_code,'category',g.category,'max_amount_minor',g.max_amount_minor,'currency',g.currency,'mode','review_required')
 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a
 JOIN public.enterprise_api_authorize(p_digest,'decision_assurance') b ON b.account_id=a.account_id AND b.key_id=a.key_id
 JOIN public.enterprise_api_authorize(p_digest,'delegation_of_authority') c ON c.account_id=a.account_id AND c.key_id=a.key_id
 JOIN public.enterprise_api_agent_grants g ON g.account_id=a.account_id AND g.key_id=a.key_id WHERE current_user='service_role';
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_agent_profile(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_agent_profile(text) TO service_role;

CREATE FUNCTION public.enterprise_api_request_action(p_digest text,p_request uuid,p_decision uuid,p_action jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE g public.enterprise_api_agent_grants%ROWTYPE; w public.workspaces%ROWTYPE; r jsonb; result jsonb; reasons jsonb:='[]'; snap jsonb; money numeric; product text; failure text; id uuid:=gen_random_uuid(); verdict text;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_decision IS NULL THEN RETURN NULL; END IF;
 IF p_action IS NULL OR jsonb_typeof(p_action)<>'object' OR (p_action-'action_code'-'amount_minor'-'currency'-'external_reference'-'action_digest')<>'{}'::jsonb
 OR jsonb_typeof(p_action->'action_code') IS DISTINCT FROM 'string' OR (p_action->>'action_code') !~ '^[a-z][a-z0-9_.-]{2,79}$'
 OR jsonb_typeof(p_action->'amount_minor') IS DISTINCT FROM 'number'
 OR jsonb_typeof(p_action->'currency') IS DISTINCT FROM 'string' OR (p_action->>'currency') !~ '^[A-Z]{3}$'
 OR jsonb_typeof(p_action->'external_reference') IS DISTINCT FROM 'string' OR length(btrim(p_action->>'external_reference')) NOT BETWEEN 1 AND 500
 OR jsonb_typeof(p_action->'action_digest') IS DISTINCT FROM 'string' OR (p_action->>'action_digest') !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 money:=(p_action->>'amount_minor')::numeric;
 IF money<0 OR money>1000000000000 OR money<>trunc(money) THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT x.* INTO g FROM public.enterprise_api_agent_grants x
 JOIN public.enterprise_api_authorize(p_digest,'decision_ledger') a ON a.key_id=x.key_id AND a.account_id=x.account_id
 JOIN public.enterprise_api_authorize(p_digest,'decision_assurance') b ON b.key_id=x.key_id AND b.account_id=x.account_id
 JOIN public.enterprise_api_authorize(p_digest,'delegation_of_authority') c ON c.key_id=x.key_id AND c.account_id=x.account_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT ws.* INTO w FROM public.workspaces ws JOIN public.enterprise_accounts e ON e.id=g.account_id AND e.organization_id=ws.organization_id
 WHERE ws.id=p_decision AND ws.source='api' AND ws.api_origin_account_id=g.account_id AND NOT coalesce(ws.is_encrypted,true) FOR SHARE OF ws,e;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF w.decision_category IS DISTINCT FROM g.category THEN reasons:=reasons||jsonb_build_array('CATEGORY_OUTSIDE_GRANT'); END IF;
 IF p_action->>'action_code' IS DISTINCT FROM g.action_code THEN reasons:=reasons||jsonb_build_array('ACTION_OUTSIDE_GRANT'); END IF;
 IF p_action->>'currency' IS DISTINCT FROM g.currency THEN reasons:=reasons||jsonb_build_array('CURRENCY_OUTSIDE_GRANT'); END IF;
 IF money>g.max_amount_minor THEN reasons:=reasons||jsonb_build_array('AMOUNT_OUTSIDE_GRANT'); END IF;
 verdict:=CASE WHEN jsonb_array_length(reasons)>0 THEN 'denied' ELSE 'review_required' END;
 IF verdict='review_required' THEN
  reasons:=reasons||jsonb_build_array('BOUND_INDEPENDENT_APPROVAL_REQUIRED');
  snap:=public.enterprise_api_governance_preflight(p_decision);
  IF snap IS NULL THEN reasons:=reasons||jsonb_build_array('POLICY_EVALUATION_UNAVAILABLE');
  ELSE snap:=jsonb_build_object('status',snap->>'status','blockers',coalesce(snap->'blockers','[]'::jsonb),'advisory_only',true); END IF;
 END IF;
 BEGIN
  FOREACH product IN ARRAY ARRAY['decision_assurance','delegation_of_authority'] LOOP
   r:=public.enterprise_api_reserve_request(p_digest,product,p_request);
   IF r->>'status' IS DISTINCT FROM 'accepted' THEN failure:=coalesce(r->>'status','unavailable'); RAISE SQLSTATE 'PD004'; END IF;
   IF (r->>'account_id')::uuid IS DISTINCT FROM g.account_id OR (r->>'key_id')::uuid IS DISTINCT FROM g.key_id THEN RAISE EXCEPTION 'Authorization changed'; END IF;
  END LOOP;
  result:=jsonb_build_object('status',verdict,'execution_allowed',false,'authorization_id',id,'request_id',p_request,'decision_id',p_decision,'agent_id',g.id,'proposed_action',p_action,'reason_codes',reasons,'governance_preflight',snap,'evaluated_at',now(),'approval_status','not_granted');
  INSERT INTO public.enterprise_api_action_requests(id,agent_id,decision_id,request_id,proposed_action,result) VALUES(id,g.id,p_decision,p_request,p_action,result);
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(p_decision,'team_note','agent','enterprise_api:'||g.id::text,jsonb_build_object('action','api_action_authorization_requested','authorization_id',id,'request_id',p_request,'agent_id',g.id,'credential_id',g.key_id,'account_id',g.account_id,'verdict',verdict,'execution_allowed',false,'reason_codes',reasons));
  RETURN result;
 EXCEPTION WHEN SQLSTATE 'PD004' THEN
  RETURN jsonb_build_object('status',failure,'execution_allowed',false);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_request_action(text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_request_action(text,uuid,uuid,jsonb) TO service_role;

-- Recovery is historical and never turns a request into an execution permit.
CREATE FUNCTION public.enterprise_api_read_action_request(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT r.result FROM public.enterprise_api_agent_grants g JOIN public.enterprise_api_action_requests r ON r.agent_id=g.id
 JOIN public.enterprise_api_authorize(p_digest,'decision_ledger') a ON a.key_id=g.key_id AND a.account_id=g.account_id
 JOIN public.enterprise_api_authorize(p_digest,'decision_assurance') b ON b.key_id=g.key_id AND b.account_id=g.account_id
 JOIN public.enterprise_api_authorize(p_digest,'delegation_of_authority') c ON c.key_id=g.key_id AND c.account_id=g.account_id
 JOIN public.enterprise_accounts e ON e.id=g.account_id JOIN public.workspaces w ON w.id=r.decision_id AND w.api_origin_account_id=e.id AND w.organization_id=e.organization_id AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
 WHERE current_user='service_role' AND r.request_id=p_request;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_action_request(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_action_request(text,uuid) TO service_role;

-- Platform administrator view; no raw credential, digest or proposed action data.
CREATE FUNCTION public.enterprise_api_admin_agent_grants(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor uuid:=auth.uid(); r jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=actor) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('agent_id',g.id,'key_id',g.key_id,'agent_name',g.agent_name,'action_code',g.action_code,'category',g.category,'max_amount_minor',g.max_amount_minor,'currency',g.currency,'authority_reference',g.authority_reference) ORDER BY g.created_at DESC),'[]'::jsonb)
 INTO r FROM (SELECT * FROM public.enterprise_api_agent_grants WHERE account_id=p_account ORDER BY created_at DESC LIMIT 500) g;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_agent_grants(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_agent_grants(uuid) TO authenticated;


-- Recover the unified decision record from the original registration request.
-- Tenant and current scope resolution stay inside SQL; the existing bundle
-- performs all metering, pagination and atomic rollback. No AI jobs are created.
CREATE FUNCTION public.enterprise_api_read_request_bundle(p_digest text,p_request uuid,p_sections text[],p_offset integer,p_limit integer,p_allow_governance_analysis boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $$
DECLARE d uuid; r jsonb;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL THEN RETURN NULL; END IF;
 SELECT w.id INTO d
 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') z
 JOIN public.enterprise_accounts a ON a.id=z.account_id
 JOIN public.workspaces w ON w.api_origin_account_id=a.id AND w.organization_id=a.organization_id
 WHERE w.api_registration_request_id=p_request AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
 FOR SHARE OF w,a;
 IF NOT FOUND THEN RETURN NULL; END IF;
 r:=public.enterprise_api_read_decision_bundle(p_digest,d,p_sections,p_offset,p_limit,p_allow_governance_analysis);
 IF r->>'status'='ok' THEN RETURN r||jsonb_build_object('request_id',p_request); END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_request_bundle(text,uuid,text[],integer,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_request_bundle(text,uuid,text[],integer,integer,boolean) TO service_role;
