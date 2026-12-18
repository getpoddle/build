-- Phase 1: link an existing, accessible decision to an asynchronous War Room execution.
-- No ownership changes, automatic commit, or expansion of existing credentials.
ALTER TABLE public.enterprise_api_war_room_sessions ADD COLUMN decision_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
 ADD COLUMN decision_link_requested boolean NOT NULL DEFAULT false;
CREATE INDEX enterprise_war_room_decision_id_idx ON public.enterprise_api_war_room_sessions(decision_id) WHERE decision_id IS NOT NULL;

CREATE FUNCTION public.enterprise_api_enqueue_linked_war_room(p_digest text,p_request uuid,p_input jsonb,p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_account uuid; v_key uuid; r jsonb;
BEGIN
 IF current_user <> 'service_role' OR p_decision IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 SELECT a.account_id,a.key_id INTO v_account,v_key
 FROM public.enterprise_api_authorize(p_digest,'war_room') a
 JOIN public.enterprise_api_authorize(p_digest,'decision_ledger') l ON l.account_id=a.account_id AND l.key_id=a.key_id
 JOIN public.enterprise_accounts e ON e.id=a.account_id
 JOIN public.workspaces w ON w.organization_id=e.organization_id AND w.id=p_decision
 WHERE NOT coalesce(w.is_encrypted,true) FOR SHARE OF w,e;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 r:=public.enterprise_api_enqueue_war_room(p_digest,p_request,p_input);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM v_account OR (r->>'key_id')::uuid IS DISTINCT FROM v_key THEN RAISE EXCEPTION 'authorization changed'; END IF;
 UPDATE public.enterprise_api_war_room_sessions SET decision_id=p_decision,decision_link_requested=true WHERE id=(r->>'session_id')::uuid AND account_id=v_account;
 IF NOT FOUND THEN RAISE EXCEPTION 'session missing'; END IF;
 RETURN r||jsonb_build_object('decision_id',p_decision);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_enqueue_linked_war_room(text,uuid,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_enqueue_linked_war_room(text,uuid,jsonb,uuid) TO service_role;

-- Published only after a genuine completed result; never imply human approval.
CREATE FUNCTION public.enterprise_api_record_linked_war_room() RETURNS trigger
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
 ) THEN
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(NEW.decision_id,'agent_analysis','agent','enterprise_api:war_room',
    jsonb_build_object('source','enterprise_api','session_id',NEW.id,'request_id',NEW.request_id,'analysis_type','war_room','executive_summary',NEW.result->'synthesis'->>'executive_summary','advisory_only',true));
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_linked_war_room() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER enterprise_api_linked_war_room_completed AFTER UPDATE OF status ON public.enterprise_api_war_room_sessions FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_record_linked_war_room();

CREATE OR REPLACE FUNCTION public.enterprise_api_read_session(p_digest text, p_product text, p_session uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_account uuid; v_result jsonb;
BEGIN
 IF p_product NOT IN ('war_room','war_room_synthesis') OR p_session IS NULL THEN RETURN NULL; END IF;
 SELECT a.account_id INTO v_account FROM public.enterprise_api_authorize(p_digest,p_product) a;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_product='war_room' THEN
 SELECT jsonb_build_object('session_id',id,'status',status,'result',result,'created_at',created_at,'completed_at',s.completed_at) || CASE WHEN s.decision_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id JOIN public.workspaces w ON w.organization_id=e.organization_id WHERE a.account_id=v_account AND w.id=s.decision_id AND NOT coalesce(w.is_encrypted,true)) THEN jsonb_build_object('decision_id',s.decision_id) ELSE '{}'::jsonb END
 INTO v_result FROM public.enterprise_api_war_room_sessions s WHERE s.account_id=v_account AND s.id=p_session;
 ELSE
 SELECT jsonb_build_object('session_id',id,'status',status,'result',result,'created_at',created_at,'completed_at',completed_at)
 INTO v_result FROM public.enterprise_api_synthesis_sessions WHERE account_id=v_account AND id=p_session;
 END IF;
 RETURN v_result;
END $function$
;

-- Revalidate linked decision access before the worker initiates any AI usage.
CREATE OR REPLACE FUNCTION public.enterprise_api_claim_war_room_job()
 RETURNS SETOF enterprise_api_war_room_jobs
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 UPDATE public.enterprise_api_war_room_jobs j SET state='claimed',claimed_at=now(),claim_token=gen_random_uuid()
 WHERE j.session_id=(SELECT q.session_id FROM public.enterprise_api_war_room_jobs q JOIN public.enterprise_api_war_room_sessions s ON s.id=q.session_id AND s.account_id=q.account_id WHERE q.state='queued' AND s.status='running' AND EXISTS (SELECT 1 FROM public.enterprise_accounts e JOIN public.enterprise_api_entitlements en ON en.account_id=e.id AND en.product_code='war_room' JOIN public.enterprise_api_products p ON p.code='war_room' AND p.enabled AND p.runtime_ready JOIN public.enterprise_licences l ON l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id WHERE e.id=q.account_id AND e.status='active' AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date) AND EXISTS (SELECT 1 FROM public.enterprise_api_requests r JOIN public.enterprise_api_keys k ON k.id=r.key_id AND k.account_id=r.account_id CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'war_room') a WHERE r.account_id=q.account_id AND r.request_id=q.request_id AND r.product_code='war_room' AND a.account_id=q.account_id AND a.key_id=k.id AND (NOT s.decision_link_requested OR EXISTS (SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,'decision_ledger') la JOIN public.enterprise_accounts e ON e.id=la.account_id JOIN public.workspaces w ON w.organization_id=e.organization_id AND w.id=s.decision_id WHERE la.account_id=q.account_id AND la.key_id=k.id AND NOT coalesce(w.is_encrypted,true)))) ORDER BY q.created_at,q.session_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
 RETURNING j.*;
$function$
;
