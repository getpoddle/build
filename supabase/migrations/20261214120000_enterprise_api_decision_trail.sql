BEGIN;
CREATE FUNCTION public.enterprise_api_read_decision_trail(p_digest text,p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_account uuid; v_org uuid; v_reservation jsonb; v_events jsonb; v_details jsonb;
BEGIN
 IF p_decision IS NULL OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT a.account_id, e.organization_id INTO v_account,v_org
 FROM public.enterprise_api_authorize(p_digest,'decision_trail') a
 JOIN public.enterprise_accounts e ON e.id=a.account_id
 JOIN public.enterprise_api_products p ON p.code='decision_trail' AND p.runtime_ready;
 IF NOT FOUND OR v_org IS NULL THEN RETURN NULL; END IF;
 -- Meter every authorized lookup, including missing records, to prevent probing.
 v_reservation:=public.enterprise_api_reserve_request(p_digest,'decision_trail',gen_random_uuid());
 IF v_reservation->>'status' IS DISTINCT FROM 'accepted' THEN
   RETURN jsonb_build_object('status',v_reservation->>'status');
 END IF;
 IF (v_reservation->>'account_id')::uuid IS DISTINCT FROM v_account THEN RAISE EXCEPTION 'Account changed'; END IF;
 -- Recheck organization binding in the same statement as data retrieval.
 SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'event_type',t.event_type,'actor_type',t.actor_type,'created_at',t.created_at) ORDER BY t.created_at,t.id)
 FROM (SELECT id,event_type,actor_type,created_at FROM public.decision_events WHERE workspace_id=w.id ORDER BY created_at,id LIMIT 1000) t),'[]'::jsonb)
 INTO v_events FROM public.workspaces w JOIN public.enterprise_accounts a ON a.organization_id=w.organization_id
 WHERE w.id=p_decision AND a.id=v_account AND a.organization_id=v_org AND a.status='active' AND NOT coalesce(w.is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT jsonb_build_object(
 'versions',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.version_number) FROM (SELECT id,version_number,content_hash,created_at FROM public.decision_versions WHERE workspace_id=w.id ORDER BY version_number LIMIT 1000) t),'[]'::jsonb),
 'approvals',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.submitted_at,t.id) FROM (SELECT id,version_id,approval_cycle,submitted_at,outcome,decided_at FROM public.decision_approval_requests WHERE workspace_id=w.id ORDER BY submitted_at,id LIMIT 1000) t),'[]'::jsonb),
 'owner_signoffs',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.signed_at,t.id) FROM (SELECT id,version_id,signed_at FROM public.decision_owner_signoffs WHERE workspace_id=w.id ORDER BY signed_at,id LIMIT 1000) t),'[]'::jsonb),
 'claims',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id) FROM (SELECT id,claim_code,claim_type,verification_status,verified_at,created_at FROM public.decision_claims WHERE workspace_id=w.id ORDER BY created_at,id LIMIT 1000) t),'[]'::jsonb)
 ) INTO v_details FROM public.workspaces w JOIN public.enterprise_accounts a ON a.organization_id=w.organization_id
 WHERE w.id=p_decision AND a.id=v_account AND a.organization_id=v_org AND a.status='active' AND NOT coalesce(w.is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- Raw event payloads, personal identifiers, claim text and document paths remain excluded.
 RETURN jsonb_build_object('status','ok','decision_id',p_decision,'events',v_events,'event_limit',1000,'details',v_details,'detail_limit_per_collection',1000);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_decision_trail(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_decision_trail(text,uuid) TO service_role;
COMMIT;
