BEGIN;
INSERT INTO public.enterprise_api_products(code,family,display_name) VALUES ('evidence_verification','governance','Evidence Verification'),('outcome_intelligence','decision_intelligence','Outcome Intelligence'),('pattern_intelligence','pattern_intelligence','Pattern Intelligence') ON CONFLICT(code) DO NOTHING;
-- Use the same version and fingerprint checks as the native app's outcome RPCs.
-- This is a read-only classification of recorded evidence, never authority.
CREATE OR REPLACE FUNCTION public.enterprise_api_outcome_version_binding(p_workspace uuid,p_version uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $binding$
 SELECT coalesce((
  SELECT CASE
   WHEN v.content IS NULL OR v.content_hash IS NULL OR v.content_hash IS DISTINCT FROM encode(sha256(convert_to(v.content::text,'UTF8')),'hex') THEN 'invalid_version'
   WHEN l.current_version_id IS DISTINCT FROM v.id THEN 'historical_version'
   WHEN l.status IS DISTINCT FROM 'approved' OR l.bound_content_hash IS DISTINCT FROM v.content_hash
     OR v.content_hash IS DISTINCT FROM public.decision_material_hash(p_workspace) THEN 'not_currently_bound'
   ELSE 'current_bound_version'
  END
  FROM public.decision_versions v LEFT JOIN public.decision_lifecycles l ON l.workspace_id=v.workspace_id
  WHERE v.workspace_id=p_workspace AND v.id=p_version
 ),'invalid_version');
$binding$;
REVOKE ALL ON FUNCTION public.enterprise_api_outcome_version_binding(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_outcome_version_binding(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.enterprise_api_outcome_measurements(p_workspace uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $measurements$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id),'[]'::jsonb) FROM (
  SELECT m.id,m.metric_id,m.version_id,v.version_number,
   CASE WHEN binding.state='invalid_version' THEN binding.state
        WHEN snapshot.valid IS NOT TRUE THEN 'invalid_metric_snapshot'
        ELSE binding.state END AS version_binding,
   CASE WHEN binding.state<>'invalid_version' AND snapshot.valid THEN
    jsonb_build_object('metric_id',m.metric_snapshot->'metric_id','name',m.metric_snapshot->'name','category',m.metric_snapshot->'category',
    'measurement_type',m.metric_snapshot->'measurement_type','unit',m.metric_snapshot->'unit','baseline_value',m.metric_snapshot->'baseline_value',
    'target_value',m.metric_snapshot->'target_value','target_min',m.metric_snapshot->'target_min','target_max',m.metric_snapshot->'target_max',
    'target_date',m.metric_snapshot->'target_date','success_criteria',m.metric_snapshot->'success_criteria')
   ELSE NULL END AS metric_snapshot,
   m.actual_value,m.actual_text,m.milestone_completed,m.measured_at
  FROM public.decision_outcome_measurements m
  LEFT JOIN public.decision_versions v ON v.id=m.version_id AND v.workspace_id=m.workspace_id
  CROSS JOIN LATERAL (SELECT public.enterprise_api_outcome_version_binding(m.workspace_id,m.version_id) AS state) binding
  CROSS JOIN LATERAL (SELECT (count(*)=1 AND coalesce(bool_and(metric.value=m.metric_snapshot),false)) AS valid
    FROM jsonb_each(CASE WHEN jsonb_typeof(v.content)='object' THEN v.content ELSE '{}'::jsonb END) section
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(section.value->'metrics')='array' THEN section.value->'metrics' ELSE '[]'::jsonb END) metric
    WHERE section.key IN ('outcome','outcomes','outcome_plan','outcome_commitments') AND metric.value->>'metric_id'=m.metric_id::text
  ) snapshot
  WHERE m.workspace_id=p_workspace ORDER BY m.id OFFSET p_offset LIMIT p_limit
 ) q;
$measurements$;
REVOKE ALL ON FUNCTION public.enterprise_api_outcome_measurements(uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_outcome_measurements(uuid,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.enterprise_api_outcome_reviews(p_workspace uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $reviews$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id),'[]'::jsonb) FROM (
  SELECT r.id,r.version_id,v.version_number,public.enterprise_api_outcome_version_binding(r.workspace_id,r.version_id) AS version_binding,
    'decision_version'::text AS review_scope,r.overall_assessment,r.executive_summary,r.lessons_learned,r.assumptions_validated,r.assumptions_invalidated,r.corrective_actions,r.reviewed_at
  FROM public.decision_outcome_reviews r
  LEFT JOIN public.decision_versions v ON v.id=r.version_id AND v.workspace_id=r.workspace_id
  WHERE r.workspace_id=p_workspace ORDER BY r.id OFFSET p_offset LIMIT p_limit
 ) q;
$reviews$;
REVOKE ALL ON FUNCTION public.enterprise_api_outcome_reviews(uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_outcome_reviews(uuid,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.enterprise_api_read_governance(p_digest text,p_decision uuid,p_product text,p_offset integer DEFAULT 0,p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_account uuid; v_org uuid; v_reservation jsonb; v_result jsonb;
BEGIN
 IF p_product IS NULL OR p_product NOT IN ('decision_ledger','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority','evidence_identification','evidence_verification','outcome_intelligence','governance_report','pattern_intelligence') OR p_decision IS NULL OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RETURN NULL; END IF;
 SELECT a.account_id,e.organization_id INTO v_account,v_org FROM public.enterprise_api_authorize(p_digest,p_product) a
 JOIN public.enterprise_accounts e ON e.id=a.account_id JOIN public.enterprise_api_products p ON p.code=p_product AND p.runtime_ready
 JOIN public.enterprise_api_entitlements en ON en.account_id=a.account_id AND en.product_code=p_product
 WHERE EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date);
 IF NOT FOUND OR v_org IS NULL THEN RETURN NULL; END IF;
 v_reservation:=public.enterprise_api_reserve_request(p_digest,p_product,gen_random_uuid());
 IF v_reservation->>'status' IS DISTINCT FROM 'accepted' THEN RETURN jsonb_build_object('status',v_reservation->>'status'); END IF;
 IF (v_reservation->>'account_id')::uuid IS DISTINCT FROM v_account THEN RAISE EXCEPTION 'Account changed'; END IF;
 SELECT jsonb_build_object('status','ok','decision_id',w.id,'product',p_product,'offset',p_offset,'limit',p_limit,'data',CASE p_product
WHEN 'decision_ledger' THEN jsonb_build_object('lifecycle',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.workspace_id) FROM (SELECT workspace_id,status,submitted_at,decided_at,revision_count,approval_cycle,current_version_id,bound_content_hash FROM public.decision_lifecycles WHERE workspace_id=w.id ORDER BY workspace_id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'decision_ownership' THEN jsonb_build_object('signoffs',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,version_id,signed_by_name,signed_by_role,signed_at,note FROM public.decision_owner_signoffs WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'decision_assurance' THEN jsonb_build_object('evaluations',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,approval_cycle,policy_id,policy_version_number,all_satisfied,created_at FROM public.decision_policy_evaluations WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'decision_exposure' THEN jsonb_build_object('challenges',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,target_claim_id,challenge_text,status,created_at FROM public.decision_challenges WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'commitments',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,description,amount,currency,created_at FROM public.decision_financial_commitments WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'evidence_identification' THEN jsonb_build_object('claims',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,claim_code,statement,claim_type,evidence_classification,source_name,source_reference FROM public.decision_claims WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'evidence_verification' THEN jsonb_build_object('verification',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,claim_code,verification_status,verification_method,verified_at,last_reviewed_at FROM public.decision_claims WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'outcome_intelligence' THEN jsonb_build_object('review_scope','decision_version','limitations','Measurements retain the approved metric snapshot. Reviews assess a decision version, not each measurement; recorded evidence is not independent verification or execution authority.','metrics',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,name,category,unit,baseline_value,target_value,target_min,target_max,target_date,retired_at FROM public.decision_outcome_metrics WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'measurements',public.enterprise_api_outcome_measurements(w.id,p_offset,p_limit),'reviews',public.enterprise_api_outcome_reviews(w.id,p_offset,p_limit))
WHEN 'governance_report' THEN jsonb_build_object('schema_version','2','generated_at',now(),'decision_status',w.decision_status,'decision_category',w.decision_category,'lifecycle',(SELECT jsonb_build_object('status',l.status,'approval_cycle',l.approval_cycle,'revision_count',l.revision_count,'bound_content_hash',l.bound_content_hash) FROM public.decision_lifecycles l WHERE l.workspace_id=w.id),'evaluations',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,approval_cycle,policy_id,policy_version_number,all_satisfied,created_at FROM public.decision_policy_evaluations WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'approvals',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,version_id,approval_cycle,outcome,decided_at FROM public.decision_approval_requests WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'ownership',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,version_id,signed_by_name,signed_by_role,signed_at FROM public.decision_owner_signoffs WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'evidence_summary',(SELECT jsonb_build_object('total_claims',count(*),'verified_claims',count(*) FILTER(WHERE verification_status='verified'),'unverified_or_other',count(*) FILTER(WHERE verification_status IS DISTINCT FROM 'verified')) FROM public.decision_claims WHERE workspace_id=w.id),'financial_commitments',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,description,amount,currency,created_at FROM public.decision_financial_commitments WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'outcome_reviews',public.enterprise_api_outcome_reviews(w.id,p_offset,p_limit),'record_versions',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,version_number,content_hash,created_at FROM public.decision_versions WHERE workspace_id=w.id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'limitations','Recorded governance evidence only; not a certification of compliance or independent verification.')
WHEN 'pattern_intelligence' THEN jsonb_build_object('scope','organization_decision_categories','schema_version','2','categories',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.category) FROM (SELECT coalesce(v.decision_category,'uncategorized') AS category,count(*) AS decision_count,count(*) FILTER (WHERE v.decision_status='approved') AS approved_count FROM public.workspaces v WHERE v.organization_id=w.organization_id AND NOT coalesce(v.is_encrypted,true) GROUP BY 1 ORDER BY 1 OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb),'decision_status_distribution',coalesce((SELECT jsonb_object_agg(q.status,q.n) FROM (SELECT coalesce(v.decision_status,'unknown') status,count(*) n FROM public.workspaces v WHERE v.organization_id=w.organization_id AND NOT coalesce(v.is_encrypted,true) GROUP BY 1) q),'{}'::jsonb),'evidence_patterns',(SELECT jsonb_build_object('claims',count(*),'verified',count(*) FILTER(WHERE c.verification_status='verified'),'other_or_unknown',count(*) FILTER(WHERE c.verification_status IS DISTINCT FROM 'verified')) FROM public.decision_claims c JOIN public.workspaces v ON v.id=c.workspace_id WHERE v.organization_id=w.organization_id AND NOT coalesce(v.is_encrypted,true)),'revision_patterns',(SELECT jsonb_build_object('observed_decisions',count(*),'mean_revisions',avg(l.revision_count),'revised_decisions',count(*) FILTER(WHERE l.revision_count>0)) FROM public.decision_lifecycles l JOIN public.workspaces v ON v.id=l.workspace_id WHERE v.organization_id=w.organization_id AND NOT coalesce(v.is_encrypted,true)),'outcome_patterns',coalesce((SELECT jsonb_object_agg(q.assessment,q.n) FROM (SELECT coalesce(r.overall_assessment,'unknown') assessment,count(*) n FROM public.decision_outcome_reviews r JOIN public.workspaces v ON v.id=r.workspace_id WHERE v.organization_id=w.organization_id AND NOT coalesce(v.is_encrypted,true) GROUP BY 1) q),'{}'::jsonb),'behavioral_analytics',(WITH eligible AS (SELECT DISTINCT ON (v.id) v.id,s.cognitive_bias_flags,s.risk_signals,s.decision_health_score FROM public.workspaces v JOIN public.workspace_synthesis s ON s.workspace_id=v.id WHERE v.organization_id=w.organization_id AND NOT coalesce(v.is_encrypted,true) ORDER BY v.id,s.generated_at DESC NULLS LAST,s.id DESC), risks AS (SELECT e.id,e.decision_health_score,CASE WHEN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.risk_signals)='array' THEN e.risk_signals ELSE '[]'::jsonb END) r WHERE r->>'severity' IN ('low','medium','high','critical')) THEN 'unknown' WHEN n.crit>=2 OR (n.crit>=1 AND n.high>=2) THEN 'high' WHEN n.crit>=1 OR n.high>=2 THEN 'medium' ELSE 'low' END AS risk_level FROM eligible e CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE r->>'severity'='critical') crit,count(*) FILTER(WHERE r->>'severity'='high') high FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.risk_signals)='array' THEN e.risk_signals ELSE '[]'::jsonb END) r) n), biases AS (SELECT f->>'bias_name' AS name,count(DISTINCT e.id) AS n FROM eligible e CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.cognitive_bias_flags)='array' THEN e.cognitive_bias_flags ELSE '[]'::jsonb END) f WHERE nullif(trim(f->>'bias_name'),'') IS NOT NULL GROUP BY 1), stats AS (SELECT count(*) n,count(*) FILTER(WHERE risk_level<>'unknown' AND decision_health_score BETWEEN 0 AND 100) classified,avg(decision_health_score) FILTER(WHERE risk_level<>'unknown' AND decision_health_score BETWEEN 0 AND 100) health,count(*) FILTER(WHERE risk_level='high' AND decision_health_score BETWEEN 0 AND 100) high,count(*) FILTER(WHERE risk_level='low' AND decision_health_score BETWEEN 0 AND 100) low FROM risks) SELECT jsonb_build_object('sample_size',n,'bias_fingerprint',coalesce((SELECT jsonb_object_agg(name,n) FROM biases),'{}'::jsonb),'dominant_bias',(SELECT name FROM biases ORDER BY n DESC,name LIMIT 1),'risk_tolerance',coalesce((SELECT jsonb_object_agg(risk_level,n) FROM (SELECT risk_level,count(*) n FROM risks GROUP BY 1) q),'{}'::jsonb),'decision_style',CASE WHEN classified<3 THEN 'insufficient_data' WHEN health>=70 AND low>=ceil(classified/2.0) THEN 'Systematic and risk-aware' WHEN health>=70 AND high>=ceil(classified/2.0) THEN 'High-conviction, high-stakes' WHEN health<50 AND high>=ceil(classified/2.0) THEN 'Risk-tolerant, process-light' WHEN health<50 THEN 'Exploratory, low structure' ELSE 'Balanced — strategic with managed risk' END,'classified_sample_size',classified,'average_health',health,'methodology','AI-generated synthesis flags; risk exposure proxy, not observed willingness to accept risk; descriptive style heuristic, minimum three classified decisions') FROM stats),'limitations','Organization-scoped synthesis only; no individual profiles.')
WHEN 'decision_map' THEN jsonb_build_object('links',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT l.id,l.linked_workspace_id,l.relationship_type,l.created_at FROM public.workspace_decision_links l JOIN public.workspaces target ON target.id=l.linked_workspace_id AND target.organization_id=w.organization_id AND NOT coalesce(target.is_encrypted,true) WHERE l.workspace_id=w.id ORDER BY l.id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb))
WHEN 'delegation_of_authority' THEN jsonb_build_object('policies',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (SELECT id,name,is_active,applicable_categories,financial_threshold,financial_currency,risk_classification,min_independent_approvers,require_accountable_owner,require_supporting_evidence,require_outcome_commitments,require_risk_assessment,version_number FROM public.decision_governance_policies WHERE organization_id=w.organization_id ORDER BY id OFFSET p_offset LIMIT p_limit) q),'[]'::jsonb)) END) INTO v_result FROM public.workspaces w JOIN public.enterprise_accounts a ON a.organization_id=w.organization_id JOIN public.enterprise_api_entitlements en ON en.account_id=a.id AND en.product_code=p_product WHERE w.id=p_decision AND a.id=v_account AND a.organization_id=v_org AND a.status='active' AND NOT coalesce(w.is_encrypted,true) AND EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=a.id AND l.organization_id=w.organization_id AND l.contract_id=en.contract_id AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_governance(text,uuid,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_governance(text,uuid,text,integer,integer) TO service_role;
CREATE OR REPLACE FUNCTION public.enterprise_api_reserve_quick_analysis(p_digest text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $quick$
DECLARE v_account uuid;
BEGIN
 SELECT a.account_id INTO v_account FROM public.enterprise_api_authorize(p_digest,'quick_analysis') a JOIN public.enterprise_accounts e ON e.id=a.account_id JOIN public.enterprise_api_products p ON p.code='quick_analysis' AND p.runtime_ready JOIN public.enterprise_api_entitlements en ON en.account_id=a.account_id AND en.product_code=p.code WHERE EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date);
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 RETURN public.enterprise_api_reserve_request(p_digest,'quick_analysis',p_request);
END $quick$;
REVOKE ALL ON FUNCTION public.enterprise_api_reserve_quick_analysis(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_reserve_quick_analysis(text,uuid) TO service_role;
COMMIT;
