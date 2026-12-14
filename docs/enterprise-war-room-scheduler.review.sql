BEGIN;
-- Apply only after the queue migration and worker deployment.
-- Vault secret enterprise_war_room_worker_secret must match the Edge Function secret.
SELECT cron.schedule('enterprise-war-room-worker','* * * * *',$worker$
 SELECT net.http_post(
 url:='https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-war-room-worker',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v.decrypted_secret),
 body:='{}'::jsonb,timeout_milliseconds:=150000)
 FROM vault.decrypted_secrets v
 WHERE v.name='enterprise_war_room_worker_secret' AND length(v.decrypted_secret)>=32
 AND EXISTS(SELECT 1 FROM public.enterprise_api_war_room_jobs WHERE state='queued')
 $worker$);
SELECT cron.alter_job(jobid,active:=false) FROM cron.job WHERE jobname='enterprise-war-room-worker';
SELECT cron.schedule('enterprise-war-room-recovery','*/5 * * * *',$recovery$
 SELECT public.enterprise_api_recover_war_room_jobs();
 $recovery$);
SELECT cron.alter_job(jobid,active:=false) FROM cron.job WHERE jobname='enterprise-war-room-recovery';
COMMIT;
-- Activate only after controlled testing and matching Vault/Edge secrets:
-- SELECT cron.alter_job(jobid,active:=true) FROM cron.job WHERE jobname IN ('enterprise-war-room-worker','enterprise-war-room-recovery');
-- Rollback: disable both named jobs using cron.alter_job(jobid,active:=false).
