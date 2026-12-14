BEGIN;
CREATE FUNCTION public.enterprise_api_read_decision_history(p_digest text,p_decision uuid,p_product text,p_offset integer DEFAULT 0,p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_account uuid; v_org uuid; v_reservation jsonb; v_result jsonb;
BEGIN
 IF p_product IS NULL OR p_product NOT IN ('decision_trail','decision_replay') OR p_decision IS NULL OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RETURN NULL; END IF;
 SELECT a.account_id,e.organization_id INTO v_account,v_org FROM public.enterprise_api_authorize(p_digest,p_product) a
 JOIN public.enterprise_accounts e ON e.id=a.account_id JOIN public.enterprise_api_products p ON p.code=p_product AND p.runtime_ready
 JOIN public.enterprise_api_entitlements en ON en.account_id=a.account_id AND en.product_code=p_product
 WHERE EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date);
 IF NOT FOUND OR v_org IS NULL THEN RETURN NULL; END IF;
 v_reservation:=public.enterprise_api_reserve_request(p_digest,p_product,gen_random_uuid());
 IF v_reservation->>'status' IS DISTINCT FROM 'accepted' THEN RETURN jsonb_build_object('status',v_reservation->>'status'); END IF;
 IF (v_reservation->>'account_id')::uuid IS DISTINCT FROM v_account THEN RAISE EXCEPTION 'Account changed'; END IF;
 SELECT jsonb_build_object('status','ok','decision_id',w.id,'product',p_product,'offset',p_offset,'limit',p_limit,
 'events',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id) FROM (SELECT id,event_type,actor_type,created_at FROM public.decision_events WHERE workspace_id=w.id ORDER BY created_at,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'versions',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.version_number,t.id) FROM (SELECT id,version_number,content_hash,created_at FROM public.decision_versions WHERE workspace_id=w.id ORDER BY version_number,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'claims',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id) FROM (SELECT id,claim_code,claim_type,statement,assumptions,verification_status,source_name,source_reference,verified_at,created_at FROM public.decision_claims WHERE workspace_id=w.id ORDER BY created_at,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'challenges',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id) FROM (SELECT id,target_claim_id,challenger_agent_role,challenge_text,rebuttal_text,status,created_at FROM public.decision_challenges WHERE workspace_id=w.id ORDER BY created_at,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'evidence',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.uploaded_at,t.id) FROM (SELECT id,original_name,mime_type,sha256_hex,source_reference,uploaded_at FROM public.decision_evidence_files WHERE workspace_id=w.id ORDER BY uploaded_at,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'evidence_links',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.linked_at,t.id) FROM (SELECT ce.id,ce.claim_id,ce.evidence_file_id,ce.linked_at FROM public.decision_claim_evidence ce JOIN public.decision_claims c ON c.id=ce.claim_id AND c.workspace_id=w.id JOIN public.decision_evidence_files f ON f.id=ce.evidence_file_id AND f.workspace_id=w.id WHERE ce.workspace_id=w.id ORDER BY ce.linked_at,ce.id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'approvals',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.submitted_at,t.id) FROM (SELECT id,version_id,approval_cycle,submitted_at,outcome,decided_at,justification FROM public.decision_approval_requests WHERE workspace_id=w.id ORDER BY submitted_at,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'owner_signoffs',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.signed_at,t.id) FROM (SELECT id,version_id,signed_at,note FROM public.decision_owner_signoffs WHERE workspace_id=w.id ORDER BY signed_at,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb),
 'snapshots',CASE WHEN p_product='decision_replay' THEN coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.snapshot_timestamp,t.id) FROM (SELECT id,decision_question,decision_status,ai_recommendation,outstanding_uncertainties,snapshot_timestamp FROM public.decision_snapshots WHERE workspace_id=w.id ORDER BY snapshot_timestamp,id OFFSET p_offset LIMIT p_limit) t),'[]'::jsonb) ELSE '[]'::jsonb END)
 INTO v_result FROM public.workspaces w JOIN public.enterprise_accounts a ON a.organization_id=w.organization_id
 JOIN public.enterprise_api_entitlements en ON en.account_id=a.id AND en.product_code=p_product
 WHERE w.id=p_decision AND a.id=v_account AND a.organization_id=v_org AND a.status='active' AND NOT coalesce(w.is_encrypted,true)
 AND EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=a.id AND l.organization_id=w.organization_id AND l.contract_id=en.contract_id AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_decision_history(text,uuid,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_decision_history(text,uuid,text,integer,integer) TO service_role;
COMMIT;
