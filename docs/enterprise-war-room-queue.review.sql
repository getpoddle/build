BEGIN;
CREATE TABLE public.enterprise_api_war_room_jobs (
 session_id uuid PRIMARY KEY REFERENCES public.enterprise_api_war_room_sessions(id) ON DELETE CASCADE,
 account_id uuid NOT NULL,
 request_id uuid NOT NULL,
 input jsonb,
 state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','claimed','completed','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 claimed_at timestamptz,
 claim_token uuid,
 finished_at timestamptz,
 UNIQUE(account_id,request_id),
 CHECK (input IS NULL OR jsonb_typeof(input)='object')
);
ALTER TABLE public.enterprise_api_war_room_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_war_room_jobs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.enterprise_api_war_room_jobs TO service_role;
CREATE INDEX enterprise_war_room_jobs_queue_idx ON public.enterprise_api_war_room_jobs(created_at) WHERE state='queued';
CREATE FUNCTION public.enterprise_api_enqueue_war_room(p_digest text,p_request uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object' OR jsonb_typeof(p_input->'question') IS DISTINCT FROM 'string' OR length(trim(p_input->>'question')) NOT BETWEEN 1 AND 4000 OR (p_input ? 'context' AND (jsonb_typeof(p_input->'context') IS DISTINCT FROM 'string' OR length(p_input->>'context')>12000)) OR (p_input - 'question' - 'context') <> '{}'::jsonb THEN
 RETURN jsonb_build_object('status','invalid_input');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(p_digest,'war_room') a JOIN public.enterprise_accounts e ON e.id=a.account_id JOIN public.enterprise_api_entitlements en ON en.account_id=e.id AND en.product_code='war_room' JOIN public.enterprise_api_products p ON p.code='war_room' AND p.runtime_ready WHERE EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date)) THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 r:=public.enterprise_api_begin_war_room(p_digest,p_request);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 INSERT INTO public.enterprise_api_war_room_jobs(session_id,account_id,request_id,input)
 VALUES((r->>'session_id')::uuid,(r->>'account_id')::uuid,p_request,p_input);
 RETURN r;
END $$;
CREATE FUNCTION public.enterprise_api_claim_war_room_job()
RETURNS SETOF public.enterprise_api_war_room_jobs LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 UPDATE public.enterprise_api_war_room_jobs j SET state='claimed',claimed_at=now(),claim_token=gen_random_uuid()
 WHERE j.session_id=(SELECT q.session_id FROM public.enterprise_api_war_room_jobs q JOIN public.enterprise_api_war_room_sessions s ON s.id=q.session_id AND s.account_id=q.account_id WHERE q.state='queued' AND s.status='running' AND EXISTS (SELECT 1 FROM public.enterprise_accounts e JOIN public.enterprise_api_entitlements en ON en.account_id=e.id AND en.product_code='war_room' JOIN public.enterprise_api_products p ON p.code='war_room' AND p.enabled AND p.runtime_ready JOIN public.enterprise_licences l ON l.account_id=e.id AND l.organization_id=e.organization_id AND l.contract_id=en.contract_id WHERE e.id=q.account_id AND e.status='active' AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date) AND EXISTS (SELECT 1 FROM public.enterprise_api_requests r JOIN public.enterprise_api_keys k ON k.id=r.key_id AND k.account_id=r.account_id CROSS JOIN LATERAL public.enterprise_api_authorize(k.key_digest,'war_room') a WHERE r.account_id=q.account_id AND r.request_id=q.request_id AND r.product_code='war_room' AND a.account_id=q.account_id AND a.key_id=k.id) ORDER BY q.created_at,q.session_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
 RETURNING j.*;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_enqueue_war_room(text,uuid,jsonb),public.enterprise_api_claim_war_room_job() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_enqueue_war_room(text,uuid,jsonb),public.enterprise_api_claim_war_room_job() TO service_role;
CREATE FUNCTION public.enterprise_api_finish_war_room_job(p_session uuid,p_claim uuid,p_result jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $queue$
DECLARE j public.enterprise_api_war_room_jobs%ROWTYPE; n integer;
BEGIN
 SELECT * INTO j FROM public.enterprise_api_war_room_jobs WHERE session_id=p_session AND claim_token=p_claim AND state='claimed' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.enterprise_api_war_room_sessions SET status=CASE WHEN p_result IS NULL THEN 'failed' ELSE 'completed' END,result=p_result,completed_at=now()
 WHERE id=j.session_id AND account_id=j.account_id AND status='running';
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE public.enterprise_api_war_room_jobs SET state=CASE WHEN n=1 AND p_result IS NOT NULL THEN 'completed' ELSE 'failed' END,input=NULL,claim_token=NULL,finished_at=now() WHERE session_id=j.session_id;
 RETURN n=1;
END $queue$;
REVOKE ALL ON FUNCTION public.enterprise_api_finish_war_room_job(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_finish_war_room_job(uuid,uuid,jsonb) TO service_role;
CREATE FUNCTION public.enterprise_api_recover_war_room_jobs()
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 WITH expired AS (
 UPDATE public.enterprise_api_war_room_jobs SET state='failed',input=NULL,claim_token=NULL,finished_at=now()
 WHERE (state='claimed' AND claimed_at<now()-interval '30 minutes') OR (state='queued' AND created_at<now()-interval '24 hours')
 RETURNING session_id,account_id
 ) UPDATE public.enterprise_api_war_room_sessions s SET status='failed',completed_at=now()
 FROM expired e WHERE s.id=e.session_id AND s.account_id=e.account_id AND s.status='running';
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_recover_war_room_jobs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_recover_war_room_jobs() TO service_role;
COMMIT;
