-- Disabled candidate; apply after decision registration and Package C.
-- Independent queue: a Quick Analysis-only licence never needs War Room.
CREATE TABLE public.enterprise_api_quick_analysis_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 key_id uuid NOT NULL,
 decision_id uuid NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 input jsonb,
 result jsonb,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','claimed','completed','failed')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 claimed_at timestamptz,
 claim_token uuid,
 finished_at timestamptz,
 UNIQUE(account_id,request_id),
 FOREIGN KEY(key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT,
 CHECK(input IS NULL OR jsonb_typeof(input)='object'),
 CHECK(result IS NULL OR jsonb_typeof(result)='object'),
 CHECK((state IN ('queued','claimed'))=(input IS NOT NULL)),
 CHECK((state='claimed')=(claim_token IS NOT NULL)),
 CHECK((state IN ('completed','failed'))=(finished_at IS NOT NULL)),
 CHECK((state='completed')=(result IS NOT NULL))
);
ALTER TABLE public.enterprise_api_quick_analysis_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_quick_analysis_jobs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.enterprise_api_quick_analysis_jobs TO service_role;
CREATE INDEX enterprise_quick_queue_idx ON public.enterprise_api_quick_analysis_jobs(created_at,id) WHERE state='queued';

-- Active original credential, both current scopes and ownership. No model call
-- or usage reservation. Used at claim, immediately before dispatch and finish.
CREATE FUNCTION public.enterprise_api_quick_job_eligible(p_job uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM public.enterprise_api_quick_analysis_jobs j
 JOIN public.enterprise_api_keys k ON k.id=j.key_id AND k.account_id=j.account_id
 JOIN public.enterprise_accounts a ON a.id=j.account_id
 JOIN public.workspaces w ON w.id=j.decision_id AND w.api_origin_account_id=a.id AND w.api_registration_request_id=j.request_id AND w.source='api' AND w.organization_id=a.organization_id AND NOT coalesce(w.is_encrypted,true)
 JOIN public.enterprise_api_requests r ON r.account_id=j.account_id AND r.key_id=j.key_id AND r.product_code='quick_analysis' AND r.request_id=j.request_id
 CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'quick_analysis') qa
 CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'decision_ledger') la
 WHERE j.id=p_job AND qa.account_id=j.account_id AND qa.key_id=j.key_id AND la.account_id=j.account_id AND la.key_id=j.key_id
 );
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_quick_job_eligible(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_quick_job_eligible(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_start_quick_decision(p_digest text,p_request uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid;k uuid;d uuid;j uuid;r jsonb;q jsonb;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 SELECT l.account_id,l.key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'decision_ledger') l JOIN public.enterprise_api_authorize(p_digest,'quick_analysis') x ON x.account_id=l.account_id AND x.key_id=l.key_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 BEGIN
  r:=public.enterprise_api_register_decision(p_digest,p_request,p_input);
  IF r->>'status' IS DISTINCT FROM 'created' THEN RETURN r; END IF;
  d:=(r->>'decision_id')::uuid;
  q:=public.enterprise_api_reserve_quick_analysis(p_digest,p_request);
  IF q->>'status' IS DISTINCT FROM 'accepted' THEN RAISE SQLSTATE 'PD016'; END IF;
  IF q->>'account_id' IS DISTINCT FROM a::text OR q->>'key_id' IS DISTINCT FROM k::text THEN RAISE EXCEPTION 'authorization changed'; END IF;
  INSERT INTO public.enterprise_api_quick_analysis_jobs(account_id,key_id,decision_id,request_id,input)
   VALUES(a,k,d,p_request,jsonb_build_object('question',btrim(p_input->>'title'),'context',btrim(p_input->>'description'))) RETURNING id INTO j;
  RETURN jsonb_build_object('status','running','decision_id',d,'session_id',j,'request_id',p_request,'workflow','quick','analysis_type','quick_analysis','response_mode','automatic','authorization_status','not_evaluated','execution_allowed',false);
 EXCEPTION WHEN SQLSTATE 'PD016' THEN RETURN jsonb_build_object('status',coalesce(q->>'status','unavailable'));
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_start_quick_decision(text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_start_quick_decision(text,uuid,jsonb) TO service_role;

CREATE FUNCTION public.enterprise_api_read_quick_decision(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('status',CASE WHEN j.state IN ('queued','claimed') THEN 'running' ELSE j.state END,'workflow','quick','analysis_type','quick_analysis',
 'decision_id',w.id,'session_id',j.id,'request_id',j.request_id,'authorization_status','not_evaluated','execution_allowed',false,'advisory_only',true,'result',j.result,
 'analysis_recorded',EXISTS(SELECT 1 FROM public.decision_events ev WHERE ev.workspace_id=w.id AND ev.event_type='agent_analysis' AND ev.payload->>'session_id'=j.id::text AND ev.payload->>'analysis_type'='quick_analysis'),
 'created_at',j.created_at,'completed_at',j.finished_at)
 FROM public.enterprise_api_authorize(p_digest,'decision_ledger') l JOIN public.enterprise_api_authorize(p_digest,'quick_analysis') qa ON qa.account_id=l.account_id AND qa.key_id=l.key_id
 JOIN public.enterprise_accounts a ON a.id=l.account_id JOIN public.enterprise_api_quick_analysis_jobs j ON j.account_id=a.id AND j.request_id=p_request
 JOIN public.workspaces w ON w.id=j.decision_id AND w.api_origin_account_id=a.id AND w.api_registration_request_id=j.request_id AND w.source='api' AND w.organization_id=a.organization_id AND NOT coalesce(w.is_encrypted,true)
 WHERE current_user='service_role';
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_quick_decision(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_quick_decision(text,uuid) TO service_role;

-- A job is claimed once. A failed/ambiguous provider response is terminal;
-- recovery never requeues or repeats a potentially billable model call.
CREATE FUNCTION public.enterprise_api_claim_quick_job()
RETURNS SETOF public.enterprise_api_quick_analysis_jobs LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
 UPDATE public.enterprise_api_quick_analysis_jobs j SET state='claimed',claimed_at=clock_timestamp(),claim_token=gen_random_uuid()
 WHERE current_user='service_role' AND j.id=(SELECT q.id FROM public.enterprise_api_quick_analysis_jobs q
 WHERE q.state='queued' AND q.created_at>clock_timestamp()-interval '24 hours' AND public.enterprise_api_quick_job_eligible(q.id)
 ORDER BY q.created_at,q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
 RETURNING j.*;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_claim_quick_job() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_claim_quick_job() TO service_role;
CREATE FUNCTION public.enterprise_api_quick_claim_current(p_job uuid,p_claim uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT current_user='service_role' AND EXISTS(SELECT 1 FROM public.enterprise_api_quick_analysis_jobs j WHERE j.id=p_job AND j.state='claimed' AND j.claim_token=p_claim AND j.claimed_at>clock_timestamp()-interval '30 minutes' AND public.enterprise_api_quick_job_eligible(j.id));
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_quick_claim_current(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_quick_claim_current(uuid,uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_finish_quick_job(p_job uuid,p_claim uuid,p_result jsonb)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE j public.enterprise_api_quick_analysis_jobs%ROWTYPE; ok boolean;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT * INTO j FROM public.enterprise_api_quick_analysis_jobs WHERE id=p_job AND state='claimed' AND claim_token=p_claim FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 ok:=p_result IS NOT NULL AND jsonb_typeof(p_result)='object' AND (p_result-'analysis'-'advisory_only')='{}'::jsonb
  AND jsonb_typeof(p_result->'analysis')='string' AND length(btrim(p_result->>'analysis')) BETWEEN 1 AND 64000 AND p_result->'advisory_only'='true'::jsonb
  AND public.enterprise_api_quick_claim_current(j.id,p_claim);
 IF ok IS TRUE THEN
  -- Keep the audit event advisory. No lifecycle approval or evidence truth.
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(j.decision_id,'agent_analysis','agent','enterprise_api:quick_analysis',jsonb_build_object('source','enterprise_api','session_id',j.id,'request_id',j.request_id,'analysis_type','quick_analysis','account_id',j.account_id,'credential_id',j.key_id,'advisory_only',true,'authorization_status','not_evaluated'));
  UPDATE public.enterprise_api_quick_analysis_jobs SET state='completed',result=p_result,input=NULL,claim_token=NULL,finished_at=clock_timestamp() WHERE id=j.id;
  RETURN 'completed';
 END IF;
 UPDATE public.enterprise_api_quick_analysis_jobs SET state='failed',result=NULL,input=NULL,claim_token=NULL,finished_at=clock_timestamp() WHERE id=j.id;
 RETURN 'failed';
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_finish_quick_job(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_finish_quick_job(uuid,uuid,jsonb) TO service_role;

CREATE FUNCTION public.enterprise_api_recover_quick_jobs()
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE n integer;
BEGIN
 IF current_user<>'service_role' THEN RETURN 0; END IF;
 WITH candidates AS (
  SELECT j.id FROM public.enterprise_api_quick_analysis_jobs j
  WHERE (j.state='queued' AND (j.created_at<=clock_timestamp()-interval '24 hours' OR NOT public.enterprise_api_quick_job_eligible(j.id)))
  OR (j.state='claimed' AND j.claimed_at<=clock_timestamp()-interval '30 minutes')
  ORDER BY j.created_at,j.id LIMIT 100 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.enterprise_api_quick_analysis_jobs j SET state='failed',input=NULL,result=NULL,claim_token=NULL,finished_at=clock_timestamp()
 FROM candidates c WHERE j.id=c.id AND j.state IN ('queued','claimed');
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_recover_quick_jobs() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_recover_quick_jobs() TO service_role;
