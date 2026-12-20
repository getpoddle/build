BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); ordinary uuid:=gen_random_uuid();
 sess uuid:=gen_random_uuid(); outside_sess uuid:=gen_random_uuid(); ordinary_sess uuid:=gen_random_uuid(); review_sess uuid:=gen_random_uuid();
 c uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); d text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'); w uuid; w2 uuid; r jsonb; reg uuid:=gen_random_uuid(); rev bigint; ver uuid:=gen_random_uuid(); content jsonb:='{"test":"version"}'; h text;
BEGIN
 INSERT INTO auth.users(id) VALUES(actor),(outsider),(reviewer),(ordinary);
 INSERT INTO auth.sessions(id,user_id) VALUES(sess,actor),(outside_sess,outsider),(ordinary_sess,ordinary),(review_sess,reviewer);
 INSERT INTO public.profiles(id) VALUES(actor),(outsider),(ordinary),(reviewer);
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(o,actor,'admin'),(o,ordinary,'member'),(o,reviewer,'member'),(gen_random_uuid(),outsider,'admin');
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Native adoption test','active',o);
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code='decision_ledger';
 INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,'decision_ledger',true,100,now()-interval '1 hour',now()+interval '1 day',100);
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,'decision_ledger');
 SET LOCAL ROLE service_role;
 r:=public.enterprise_api_register_decision(d,reg,'{"title":"API draft to adopt","description":"No application user yet"}'); w:=(r->>'decision_id')::uuid;
 r:=public.enterprise_api_register_decision(d,gen_random_uuid(),'{"title":"Second API draft","description":"No application user yet"}'); w2:=(r->>'decision_id')::uuid;
 IF w IS NULL OR w2 IS NULL THEN RAISE EXCEPTION 'Registration failed'; END IF;
 RESET ROLE;
 IF to_regprocedure('public.enterprise_api_native_workspace_access(uuid)') IS NOT NULL OR has_function_privilege('service_role','public.enterprise_api_adopt_decision(uuid,text)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_list_adoptable_decisions(uuid)','EXECUTE') OR has_table_privilege('authenticated','public.enterprise_api_decision_adoptions','INSERT') THEN RAISE EXCEPTION 'Public adoption administration exposed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',sess)::text,true);
 SET LOCAL ROLE authenticated;
 IF public.enterprise_api_adopt_decision(w,'Accept responsibility')->>'status' IS DISTINCT FROM 'unavailable' THEN RAISE EXCEPTION 'Default release enabled'; END IF;
 RESET ROLE;
 UPDATE public.enterprise_api_adoption_release SET enabled=true;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',outside_sess)::text,true);
 SET LOCAL ROLE authenticated;
 IF public.enterprise_api_adopt_decision(w,'Foreign actor') IS NOT NULL OR jsonb_array_length(public.enterprise_api_list_adoptable_decisions(o)->'decisions')<>0 THEN RAISE EXCEPTION 'Cross-tenant adoption'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claim.sub',ordinary::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',ordinary_sess)::text,true);
 SET LOCAL ROLE authenticated;
 IF public.enterprise_api_adopt_decision(w,'Ordinary member') IS NOT NULL OR jsonb_array_length(public.enterprise_api_list_adoptable_decisions(o)->'decisions')<>0 THEN RAISE EXCEPTION 'Ordinary member adoption'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 -- mismatching or revoked app session cannot claim a decision
 SET LOCAL ROLE authenticated;
 IF public.enterprise_api_adopt_decision(w,'Wrong session') IS NOT NULL THEN RAISE EXCEPTION 'Session mismatch'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',sess)::text,true);
 UPDATE auth.users SET is_anonymous=true WHERE id=actor;
 SET LOCAL ROLE authenticated;
 IF public.enterprise_api_adopt_decision(w,'Anonymous session') IS NOT NULL THEN RAISE EXCEPTION 'Anonymous adoption accepted'; END IF;
 RESET ROLE;
 UPDATE auth.users SET is_anonymous=false WHERE id=actor;
 SET LOCAL ROLE authenticated;
 r:=public.enterprise_api_list_adoptable_decisions(o);
 IF r->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(r->'decisions')<>2 THEN RAISE EXCEPTION 'Adoption inbox failed: %',r; END IF;
 BEGIN
  UPDATE public.workspaces SET owner_id=actor WHERE id=w;
  RAISE EXCEPTION 'Direct takeover accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.enterprise_api_adopt_decision(w,' ')->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Missing reason accepted'; END IF;
 r:=public.enterprise_api_adopt_decision(w,'Accept native decision custody');
 IF r->>'status' IS DISTINCT FROM 'adopted' OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR r->>'lifecycle_status' IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'Adoption failed: %',r; END IF;
 IF public.get_workspace_role(w,actor) IS DISTINCT FROM 'owner' OR NOT public.is_workspace_admin_or_owner(w,actor) THEN RAISE EXCEPTION 'Native owner role unavailable'; END IF;
 IF public.enterprise_api_adopt_decision(w,'Duplicate')->>'status' IS DISTINCT FROM 'already_adopted' THEN RAISE EXCEPTION 'Duplicate adoption accepted'; END IF;
 BEGIN
  UPDATE public.decision_lifecycles SET status='approved' WHERE workspace_id=w;
  RAISE EXCEPTION 'Direct lifecycle approval accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 DELETE FROM public.workspaces WHERE id=w;
 IF NOT EXISTS(SELECT 1 FROM public.workspaces WHERE id=w) THEN RAISE EXCEPTION 'Canonical deletion accepted'; END IF;
 RESET ROLE;
 SET CONSTRAINTS enforce_workspace_membership_owner IMMEDIATE;
 SET CONSTRAINTS enforce_workspace_membership_owner DEFERRED;
 IF NOT EXISTS(SELECT 1 FROM public.workspaces WHERE id=w AND owner_id=actor AND source='api' AND api_origin_account_id=a AND api_registration_request_id=reg)
 OR NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=w AND status='draft' AND current_version_id IS NULL)
 OR (SELECT count(*) FROM public.enterprise_api_decision_adoptions WHERE decision_id=w)<>1
 OR NOT EXISTS(SELECT 1 FROM public.decision_events WHERE workspace_id=w AND actor_id=actor::text AND payload->>'action'='api_decision_adopted')
 THEN RAISE EXCEPTION 'Provenance, state or immutable receipt missing'; END IF;
 -- Native privileged ownership helpers must still reject non-org users.
 BEGIN
  INSERT INTO public.workspace_members(workspace_id,user_id,role) VALUES(w,outsider,'admin');
  RAISE EXCEPTION 'Foreign workspace approver accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT revision INTO rev FROM public.enterprise_api_input_revisions WHERE scope='decision' AND scope_id=w::text;
 INSERT INTO public.workspace_members(workspace_id,user_id,role) VALUES(w,reviewer,'admin');
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_input_revisions WHERE scope='decision' AND scope_id=w::text AND revision>coalesce(rev,0)) THEN RAISE EXCEPTION 'Membership change did not invalidate captured agent inputs'; END IF;
 -- Simulate native privileged approval writes with actual actor claim. The
 -- real native RPC is validated separately on Frankfurt-compatible schema.
 h:=encode(sha256(convert_to(content::text,'UTF8')),'hex');
 UPDATE public.workspaces SET fixture_material_content=content WHERE id=w;
 INSERT INTO public.decision_versions(id,workspace_id,version_number,content_hash,content) VALUES(ver,w,1,h,content);
 INSERT INTO public.decision_approval_requests(id,workspace_id,version_id,approval_cycle,approver_user_id,outcome) VALUES(gen_random_uuid(),w,ver,1,reviewer,'pending');
 UPDATE public.decision_lifecycles SET status='under_review',approval_cycle=1,current_version_id=ver,bound_content_hash=h WHERE workspace_id=w;
 PERFORM set_config('request.jwt.claim.sub',reviewer::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',review_sess)::text,true);
 UPDATE public.decision_approval_requests SET outcome='approved' WHERE workspace_id=w;
 UPDATE public.decision_lifecycles SET status='approved' WHERE workspace_id=w;
 IF NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=w AND status='approved' AND current_version_id=ver) THEN RAISE EXCEPTION 'Current native reviewer blocked'; END IF;
 DELETE FROM public.organization_members WHERE organization_id=o AND user_id=reviewer;
 SET LOCAL ROLE authenticated;
 IF public.get_workspace_role(w,reviewer) IS NOT NULL OR public.is_workspace_admin_or_owner(w,reviewer) OR EXISTS(SELECT 1 FROM public.workspaces WHERE id=w) THEN RAISE EXCEPTION 'Revoked reviewer retains native access'; END IF;
 RESET ROLE;
 BEGIN
  UPDATE public.decision_lifecycles SET status='approved' WHERE workspace_id=w;
  RAISE EXCEPTION 'Revoked reviewer changed lifecycle';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- Original API access survives human revocation/adoption; human adoption never alters licence.
 PERFORM set_config('request.jwt.claim.sub','',true);
 SET LOCAL ROLE service_role;
 r:=public.enterprise_api_get_decision(d,w);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'lifecycle_status' IS DISTINCT FROM 'approved' OR r->>'owner_kind' IS DISTINCT FROM 'organization' OR r->>'app_handoff_status' IS DISTINCT FROM 'adopted' THEN RAISE EXCEPTION 'Canonical API read changed: %',r; END IF;
 RESET ROLE;
 -- Suspending licence disables new adoption and native human authority.
 UPDATE public.enterprise_licences SET status='suspended' WHERE account_id=a;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',sess)::text,true);
 SET LOCAL ROLE authenticated;
 IF public.enterprise_api_adopt_decision(w2,'Suspended') IS NOT NULL OR public.get_workspace_role(w,actor) IS NOT NULL THEN RAISE EXCEPTION 'Suspension bypass'; END IF;
 RESET ROLE;
END $$;
ROLLBACK;
