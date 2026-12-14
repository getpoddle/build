BEGIN;
DO $test$
DECLARE a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); d text:=repeat('e',64); r jsonb; sid uuid; j public.enterprise_api_war_room_jobs%ROWTYPE; role_name text; signature text;
BEGIN
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Queue test','active',o);
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code='war_room';
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,'war_room',true,10,now()-interval '1 hour',now()+interval '1 day',100);
 INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,'war_room');
 r:=public.enterprise_api_enqueue_war_room(d,req,'{"question":"test"}');
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'enqueue failed: %',r; END IF;
 sid:=(r->>'session_id')::uuid;
 IF public.enterprise_api_enqueue_war_room(d,req,'{"question":"test"}')->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'duplicate accepted'; END IF;
 UPDATE public.enterprise_licences SET status='suspended' WHERE account_id=a;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_claim_war_room_job()) THEN RAISE EXCEPTION 'suspended job claimed'; END IF;
 UPDATE public.enterprise_licences SET status='active' WHERE account_id=a;
 SELECT * INTO j FROM public.enterprise_api_claim_war_room_job();
 IF j.session_id IS DISTINCT FROM sid OR j.claim_token IS NULL THEN RAISE EXCEPTION 'claim failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_claim_war_room_job()) THEN RAISE EXCEPTION 'double claim'; END IF;
 IF public.enterprise_api_finish_war_room_job(sid,gen_random_uuid(),'{}') THEN RAISE EXCEPTION 'wrong claim accepted'; END IF;
 IF NOT public.enterprise_api_finish_war_room_job(sid,j.claim_token,'{}') THEN RAISE EXCEPTION 'finish failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_war_room_jobs WHERE session_id=sid AND state='completed' AND input IS NULL) THEN RAISE EXCEPTION 'cleanup failed'; END IF;
 r:=public.enterprise_api_enqueue_war_room(d,gen_random_uuid(),'{"question":"expired"}');
 sid:=(r->>'session_id')::uuid;
 UPDATE public.enterprise_api_war_room_jobs SET created_at=now()-interval '25 hours' WHERE session_id=sid;
 IF public.enterprise_api_recover_war_room_jobs()<>1 THEN RAISE EXCEPTION 'recovery failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_war_room_jobs WHERE session_id=sid AND state='failed' AND input IS NULL) THEN RAISE EXCEPTION 'recovery cleanup failed'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
 IF has_table_privilege(role_name,'public.enterprise_api_war_room_jobs','SELECT') THEN RAISE EXCEPTION 'queue exposure'; END IF;
 FOREACH signature IN ARRAY ARRAY['enterprise_api_enqueue_war_room(text,uuid,jsonb)','enterprise_api_claim_war_room_job()','enterprise_api_finish_war_room_job(uuid,uuid,jsonb)','enterprise_api_recover_war_room_jobs()'] LOOP
 IF has_function_privilege(role_name,'public.'||signature,'EXECUTE') THEN RAISE EXCEPTION 'RPC exposure'; END IF;
 END LOOP;
 END LOOP;
END $test$;
ROLLBACK;
