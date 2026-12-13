BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); ca uuid:=gen_random_uuid(); cb uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); ka uuid:=gen_random_uuid(); kb uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); sid uuid; r jsonb; d1 text:=repeat('a',64); d2 text:=repeat('b',64);
BEGIN
 INSERT INTO public.admins(id) VALUES(actor);
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status) VALUES(a,'Test A','active'),(b,'Test B','active');
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(ca,a,'active',current_date-1,current_date+30),(cb,b,'active',current_date-1,current_date+30);
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code='war_room';
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,ca,'war_room',true,1,now()-interval '1 hour',now()+interval '1 day',1),(b,cb,'war_room',true,5,now()-interval '1 hour',now()+interval '1 day',1);
 INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(ka,a,d1,now()+interval '1 day'),(kb,b,d2,now()+interval '1 day');
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(ka,a,'war_room'),(kb,b,'war_room');
 r:=public.enterprise_api_begin_war_room(d1,req);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Reservation failed'; END IF;
 sid:=(r->>'session_id')::uuid;
 IF public.enterprise_api_read_session(d1,'war_room',sid) IS NULL OR public.enterprise_api_read_session(d2,'war_room',sid) IS NOT NULL THEN RAISE EXCEPTION 'Tenant isolation failed'; END IF;
 IF public.enterprise_api_begin_war_room(d1,req)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate accepted'; END IF;
 IF public.enterprise_api_begin_war_room(d1,gen_random_uuid())->>'status' IS DISTINCT FROM 'quota_exceeded' THEN RAISE EXCEPTION 'Quota bypass'; END IF;
 IF public.enterprise_api_begin_war_room(d2,req)->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Independent tenant request rejected'; END IF;
 IF public.enterprise_api_begin_war_room(d2,gen_random_uuid())->>'status' IS DISTINCT FROM 'rate_limited' THEN RAISE EXCEPTION 'Rate limit bypass'; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 UPDATE public.enterprise_api_war_room_sessions SET status='failed',completed_at=now() WHERE id=sid;
 IF NOT public.enterprise_api_admin_credit_failed(a,'war_room',req,'Test credit') THEN RAISE EXCEPTION 'Credit failed'; END IF;
 IF public.enterprise_api_admin_credit_failed(a,'war_room',req,'Duplicate credit') THEN RAISE EXCEPTION 'Double credit'; END IF;
 IF (SELECT consumed FROM public.enterprise_api_usage WHERE account_id=a AND product_code='war_room') IS DISTINCT FROM 0::bigint THEN RAISE EXCEPTION 'Credit balance incorrect'; END IF;
 UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE id=ka;
 IF public.enterprise_api_read_session(d1,'war_room',sid) IS NOT NULL THEN RAISE EXCEPTION 'Revoked key accepted'; END IF;
 UPDATE public.enterprise_contracts SET end_date=current_date-1 WHERE id=cb;
 IF public.enterprise_api_begin_war_room(d2,gen_random_uuid())->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'Expired contract accepted'; END IF;
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 BEGIN
 PERFORM public.enterprise_api_admin_snapshot();
 RAISE EXCEPTION 'Non-admin snapshot accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
ROLLBACK;
