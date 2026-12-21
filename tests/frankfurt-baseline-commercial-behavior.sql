-- Run only inside the disposable Frankfurt baseline rehearsal transaction,
-- after the exact release SQL and all catalog/ACL checks have completed.
DO $$ BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
    OR EXISTS (SELECT 1 FROM public.enterprise_accounts)
    OR EXISTS (SELECT 1 FROM auth.users)
    OR EXISTS (SELECT 1 FROM public.workspaces)
 THEN RAISE EXCEPTION 'Refusing commercial rehearsal outside empty baseline'; END IF;
END $$;

-- Minimal synthetic managed-auth columns required by the recovered signup
-- trigger. No identities, real credentials or production ACLs are imported.
ALTER TABLE auth.users ADD COLUMN email text;
ALTER TABLE auth.users ADD COLUMN raw_user_meta_data jsonb DEFAULT '{}'::jsonb;
-- Model only the trusted server role's RLS bypass within this test transaction.
-- Client roles remain unprivileged. All changes below are rolled back.
ALTER ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public,auth TO service_role;
GRANT SELECT,UPDATE ON public.enterprise_accounts,public.workspaces TO service_role;
GRANT SELECT ON public.enterprise_api_keys,public.enterprise_api_key_scopes,
 public.enterprise_api_entitlements,public.enterprise_api_products,
 public.enterprise_contracts,public.enterprise_licences,public.enterprise_api_usage,
 public.enterprise_api_requests,public.enterprise_api_war_room_sessions TO service_role;
GRANT INSERT ON public.workspaces,public.decision_lifecycles,public.decision_events TO service_role;
GRANT SELECT ON public.decision_lifecycles,public.decision_events,public.workspace_creation_log TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_authorize(text,text),
 public.enterprise_api_reserve_request(text,text,uuid),
 public.enterprise_check_workspace_slot(uuid) TO service_role;

-- Two isolated organizations, full real relational constraints and captured
-- production triggers. The human owner here is a synthetic organization
-- administrator, not the API decision owner or caller.
INSERT INTO public.enterprise_api_products(code,display_name,enabled,runtime_ready)
 VALUES('decision_ledger','Decision Ledger',true,true);
DO $$
DECLARE i integer; u uuid; o uuid; a uuid; c uuid; k uuid;
BEGIN
 FOR i IN 1..2 LOOP
  u:=gen_random_uuid(); o:=gen_random_uuid(); a:=gen_random_uuid(); c:=gen_random_uuid(); k:=gen_random_uuid();
  INSERT INTO auth.users(id,email) VALUES(u,'baseline-'||i||'@example.invalid');
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u) THEN RAISE EXCEPTION 'Recovered signup trigger failed'; END IF;
  INSERT INTO public.organizations(id,name,slug,owner_id) VALUES(o,'Synthetic tenant '||i,'baseline-tenant-'||i,u);
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(o,u,'owner');
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic tenant '||i,'active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end,max_workspaces)
   VALUES(a,o,c,'active',current_date-1,current_date+30,1);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,repeat(i::text,64),now()+interval '1 day');
  INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute)
   VALUES(a,c,'decision_ledger',true,20,now()-interval '1 hour',now()+interval '1 day',100);
  INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,'decision_ledger');
 END LOOP;
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; req uuid:=gen_random_uuid(); did uuid; a uuid; before_usage jsonb;
BEGIN
 r:=public.enterprise_api_read_access(repeat('1',64));
 IF r->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(r->'capabilities')<>1
  OR r->'capabilities'->0->>'code' IS DISTINCT FROM 'decision_ledger' THEN RAISE EXCEPTION 'Licensed access summary failed: %',r; END IF;
 a:=(r->>'account_id')::uuid;
 r:=public.enterprise_api_register_decision(repeat('1',64),req,'{"title":"Synthetic decision","description":"No application user owns this decision"}');
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Canonical registration failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.workspaces WHERE id=did AND source='api' AND owner_id IS NULL AND api_origin_account_id=a)
  OR NOT EXISTS(SELECT 1 FROM public.workspace_creation_log WHERE workspace_id=did AND owner_id IS NULL AND api_origin_account_id=a)
  OR NOT EXISTS(SELECT 1 FROM public.decision_events WHERE workspace_id=did AND event_type='decision_created' AND actor_type='system')
  OR NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN
  RAISE EXCEPTION 'Missing organization provenance, audit or draft lifecycle';
 END IF;
 before_usage:=public.enterprise_api_read_access(repeat('1',64));
 IF public.enterprise_api_register_decision(repeat('1',64),req,'{"title":"Duplicate","description":"Same request"}')->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate registration accepted'; END IF;
 IF public.enterprise_api_register_decision(repeat('1',64),gen_random_uuid(),'{"title":"Over capacity","description":"Different request"}')->>'status' IS DISTINCT FROM 'capacity_unavailable' THEN RAISE EXCEPTION 'Workspace capacity bypass'; END IF;
 IF before_usage->'capabilities' IS DISTINCT FROM public.enterprise_api_read_access(repeat('1',64))->'capabilities' THEN RAISE EXCEPTION 'Rejected registration consumed usage'; END IF;
 IF public.enterprise_api_read_automatic_decision(repeat('2',64),NULL,did,ARRAY[]::text[],0,10,false,false,false) IS NOT NULL THEN RAISE EXCEPTION 'Cross-tenant response exposed'; END IF;
 r:=public.enterprise_api_read_automatic_decision(repeat('1',64),req,NULL,ARRAY[]::text[],0,10,false,false,false);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->'decision'->>'title' IS DISTINCT FROM 'Synthetic decision'
  OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR r->>'authorization_status' IS DISTINCT FROM 'not_evaluated' THEN
  RAISE EXCEPTION 'Unified response failed or asserted authorization: %',r;
 END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_licences SET status='suspended' WHERE account_id=(SELECT account_id FROM public.enterprise_api_keys WHERE key_digest=repeat('1',64));
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF public.enterprise_api_read_access(repeat('1',64)) IS NOT NULL
 OR public.enterprise_api_register_decision(repeat('1',64),gen_random_uuid(),'{"title":"Suspended","description":"Must fail"}')->>'status' IS DISTINCT FROM 'unauthorized'
 THEN RAISE EXCEPTION 'Suspended licence still grants access'; END IF;
 IF public.enterprise_api_read_access(repeat('2',64))->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'Suspension leaked across tenants'; END IF;
END $$;
RESET ROLE;
