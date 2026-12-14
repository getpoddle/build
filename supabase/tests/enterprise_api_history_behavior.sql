BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); foreign_w uuid:=gen_random_uuid(); d text:=repeat('c',64); r jsonb;
BEGIN
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'History test','active',o);
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_trail','decision_replay');
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,'decision_trail',true,3,now()-interval '1 hour',now()+interval '1 day',100);
 INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,'decision_trail');
 INSERT INTO public.workspaces VALUES(w,o,false),(foreign_w,gen_random_uuid(),false);
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type) VALUES(w,'first','human'),(w,'second','human'),(foreign_w,'secret','human');
 r:=public.enterprise_api_read_decision_history(d,w,'decision_trail',0,1);
 IF r->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(r->'events') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Page failed'; END IF;
 IF public.enterprise_api_read_decision_history(d,foreign_w,'decision_trail',0,1) IS NOT NULL THEN RAISE EXCEPTION 'Tenant leak'; END IF;
 IF public.enterprise_api_read_decision_history(d,w,'decision_replay',0,1) IS NOT NULL THEN RAISE EXCEPTION 'Replay scope bypass'; END IF;
 r:=public.enterprise_api_read_decision_history(d,w,'decision_trail',1,1);
 IF r->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(r->'events') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Second page failed'; END IF;
 IF public.enterprise_api_read_decision_history(d,w,'decision_trail',0,1)->>'status' IS DISTINCT FROM 'quota_exceeded' THEN RAISE EXCEPTION 'Quota bypass'; END IF;
 UPDATE public.enterprise_licences SET status='suspended' WHERE account_id=a;
 IF public.enterprise_api_read_decision_history(d,w,'decision_trail',0,1) IS NOT NULL THEN RAISE EXCEPTION 'Suspension bypass'; END IF;
 IF has_function_privilege('anon','public.enterprise_api_read_decision_history(text,uuid,text,integer,integer)','EXECUTE') OR has_function_privilege('authenticated','public.enterprise_api_read_decision_history(text,uuid,text,integer,integer)','EXECUTE') THEN RAISE EXCEPTION 'Public RPC exposure'; END IF;
END $$;
ROLLBACK;
