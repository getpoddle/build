-- Included inside the linked Quick Analysis behavior transaction. These
-- stubs do not make real HTTP calls, start cron, or access a real Vault.
CREATE SCHEMA cron;
CREATE SCHEMA vault;
CREATE SCHEMA net;
CREATE TABLE cron.job(jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,jobname text UNIQUE,schedule text,command text,database text DEFAULT current_database(),username text DEFAULT current_user,active boolean DEFAULT true);
CREATE FUNCTION cron.schedule(job_name text,schedule text,command text)
RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname,schedule,command) VALUES($1,$2,$3) RETURNING jobid $$;
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL,command text DEFAULT NULL,database text DEFAULT NULL,username text DEFAULT NULL,active boolean DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$UPDATE cron.job j SET active=coalesce($6,j.active) WHERE j.jobid=$1$$;
CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text);
CREATE TABLE net.test_dispatches(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,target text NOT NULL);
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}'::jsonb,params jsonb DEFAULT '{}'::jsonb,headers jsonb DEFAULT '{}'::jsonb,timeout_milliseconds integer DEFAULT 1000)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE r bigint;
BEGIN
 IF url<>'https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-quick-analysis-worker'
 OR headers->>'Authorization' IS DISTINCT FROM ('Bearer '||repeat('x',32))
 OR headers->>'Content-Type' IS DISTINCT FROM 'application/json' OR body<>'{}'::jsonb THEN
 RAISE EXCEPTION 'Invalid mock dispatch';
 END IF;
 INSERT INTO net.test_dispatches(target) VALUES(url) RETURNING id INTO r;
 RETURN r;
END $$;
\i docs/enterprise-quick-analysis-scheduler.review.sql
DO $$
BEGIN
 IF has_schema_privilege('authenticated','enterprise_internal','USAGE') OR has_function_privilege('service_role','enterprise_internal.dispatch_quick_worker()','EXECUTE') OR has_function_privilege('anon','enterprise_internal.dispatch_quick_worker()','EXECUTE') THEN RAISE EXCEPTION 'Worker dispatch exposed'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobname='enterprise-quick-analysis-worker' AND NOT active AND schedule='* * * * *')<>1 THEN RAISE EXCEPTION 'Scheduler is not dormant';END IF;
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL THEN RAISE EXCEPTION 'Disabled scheduler dispatched';END IF;
END $$;
-- Start a synthetic queue job with the account already created by the Quick
-- fixture, then prove every scheduler admission check without network.
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF public.enterprise_api_start_quick_decision(repeat('a',64),'99500000-0000-4000-8000-000000000003','{"title":"Scheduler validation","description":"No real model or HTTP"}')->>'status' IS DISTINCT FROM 'running' THEN RAISE EXCEPTION 'Scheduler queue fixture failed';END IF;
END $$;
RESET ROLE;
UPDATE cron.job SET active=true WHERE jobname='enterprise-quick-analysis-worker';
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL THEN RAISE EXCEPTION 'Missing secrets dispatched';END IF;
END $$;
INSERT INTO vault.decrypted_secrets VALUES('enterprise_quick_analysis_worker_url','https://invalid.example/functions/v1/enterprise-api-quick-analysis-worker'),('enterprise_quick_analysis_worker_secret',repeat('x',32));
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL THEN RAISE EXCEPTION 'Untrusted URL dispatched';END IF;
END $$;
UPDATE vault.decrypted_secrets SET decrypted_secret='https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-quick-analysis-worker' WHERE name='enterprise_quick_analysis_worker_url';
INSERT INTO vault.decrypted_secrets VALUES('enterprise_quick_analysis_worker_secret',repeat('x',32));
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL THEN RAISE EXCEPTION 'Duplicate secret dispatched';END IF;
END $$;
DELETE FROM vault.decrypted_secrets WHERE name='enterprise_quick_analysis_worker_secret';
INSERT INTO vault.decrypted_secrets VALUES('enterprise_quick_analysis_worker_secret','too-short');
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL THEN RAISE EXCEPTION 'Short secret dispatched';END IF;
END $$;
UPDATE vault.decrypted_secrets SET decrypted_secret=repeat('x',32) WHERE name='enterprise_quick_analysis_worker_secret';
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NULL THEN RAISE EXCEPTION 'Valid mock dispatch rejected';END IF;
 IF (SELECT count(*) FROM net.test_dispatches)<>1 THEN RAISE EXCEPTION 'Valid mock dispatch missing';END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$ DECLARE j record;BEGIN
 SELECT * INTO j FROM public.enterprise_api_claim_quick_job();IF j.request_id IS DISTINCT FROM '99500000-0000-4000-8000-000000000003'::uuid THEN RAISE EXCEPTION 'Unexpected claim';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL THEN RAISE EXCEPTION 'Fresh claim dispatched';END IF;
END $$;
UPDATE public.enterprise_api_quick_analysis_jobs SET claimed_at=clock_timestamp()-interval '31 minutes' WHERE request_id='99500000-0000-4000-8000-000000000003';
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NULL THEN RAISE EXCEPTION 'Abandoned claim dispatch rejected';END IF;
 IF (SELECT count(*) FROM net.test_dispatches)<>2 THEN RAISE EXCEPTION 'Abandoned claim not dispatched for recovery';END IF;
END $$;
UPDATE cron.job SET command='SELECT 1;' WHERE jobname='enterprise-quick-analysis-worker';
DO $$ BEGIN
 IF enterprise_internal.dispatch_quick_worker() IS NOT NULL OR (SELECT count(*) FROM net.test_dispatches)<>2 THEN RAISE EXCEPTION 'Changed cron command dispatched';END IF;
END $$;
