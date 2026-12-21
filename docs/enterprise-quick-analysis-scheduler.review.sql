-- Frankfurt-only controlled release candidate. Apply after the linked Quick
-- Analysis queue, in a transaction. No URL/token appears in cron.job.command.
-- The new job is inactive from its first committed state. No network call is
-- made at install time. Do not apply this production-targeted file to PoddleUS.
CREATE SCHEMA IF NOT EXISTS enterprise_internal;
REVOKE ALL ON SCHEMA enterprise_internal FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION enterprise_internal.dispatch_quick_worker()
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path TO '' AS $$
DECLARE
 v_url text; v_secret text; v_urls int; v_secrets int;
BEGIN
 IF current_user <> 'postgres' THEN RETURN NULL; END IF;
 -- Disabled, changed, or user-owned jobs must not dispatch.
 IF NOT EXISTS (
   SELECT 1 FROM cron.job
   WHERE jobname='enterprise-quick-analysis-worker'
   AND active AND username=current_user AND database=current_database()
   AND command='SELECT enterprise_internal.dispatch_quick_worker();'
 ) THEN RETURN NULL; END IF;
 -- A live claim is not requeued. Only pending work or an abandoned claim
 -- needs a worker invocation. Recovery and claim authorization live in SQL.
 IF NOT EXISTS (
   SELECT 1 FROM public.enterprise_api_quick_analysis_jobs
   WHERE state='queued' OR (state='claimed' AND claimed_at<=clock_timestamp()-interval '30 minutes')
 ) THEN RETURN NULL; END IF;
 SELECT count(*),min(decrypted_secret) INTO v_urls,v_url
 FROM vault.decrypted_secrets WHERE name='enterprise_quick_analysis_worker_url';
 SELECT count(*),min(decrypted_secret) INTO v_secrets,v_secret
 FROM vault.decrypted_secrets WHERE name='enterprise_quick_analysis_worker_secret';
 -- Exact endpoint only: neither arbitrary redirects nor another project may
 -- receive the worker credential. Reject duplicate or malformed Vault input.
 IF v_urls<>1 OR v_secrets<>1
 OR v_url IS DISTINCT FROM 'https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-quick-analysis-worker'
 OR v_secret IS NULL OR v_secret !~ '^[A-Za-z0-9_-]{32,128}$'
 THEN RETURN NULL; END IF;
 RETURN net.http_post(
   url:=v_url,body:='{}'::jsonb,
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_secret),
   timeout_milliseconds:=10000
 );
END $$;
REVOKE ALL ON FUNCTION enterprise_internal.dispatch_quick_worker() FROM PUBLIC,anon,authenticated,service_role;

DO $$
DECLARE job_id bigint;
BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Scheduler installation is owner-operated'; END IF;
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='enterprise-quick-analysis-worker') THEN
   RAISE EXCEPTION 'Quick Analysis scheduler already present; inspect rather than overwrite';
 END IF;
 -- Schedule and disable atomically; pg_cron cannot see an uncommitted job.
 job_id:=cron.schedule('enterprise-quick-analysis-worker','* * * * *','SELECT enterprise_internal.dispatch_quick_worker();');
 PERFORM cron.alter_job(job_id,active:=false);
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobid=job_id AND NOT active AND username=current_user AND database=current_database()) THEN
   RAISE EXCEPTION 'Scheduler was not installed in dormant state';
 END IF;
END $$;
