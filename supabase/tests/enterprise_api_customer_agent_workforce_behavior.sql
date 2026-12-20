BEGIN;
-- The isolated fixture previously omitted the membership role used by the app.
ALTER TABLE public.organization_members ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';
INSERT INTO public.organization_members(organization_id,user_id,role) VALUES
 ('aa000000-0000-4000-8000-000000000001','aa100000-0000-4000-8000-000000000001','admin'),
 ('aa000000-0000-4000-8000-000000000001','aa100000-0000-4000-8000-000000000002','member'),
 ('aa000000-0000-4000-8000-000000000002','aa100000-0000-4000-8000-000000000003','owner');
INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES
 ('aa200000-0000-4000-8000-000000000001','A','active','aa000000-0000-4000-8000-000000000001'),
 ('aa200000-0000-4000-8000-000000000002','B','active','aa000000-0000-4000-8000-000000000002');
INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES
 ('aa300000-0000-4000-8000-000000000001','aa200000-0000-4000-8000-000000000001',repeat('1',64),now()+interval '1 day'),
 ('aa300000-0000-4000-8000-000000000002','aa200000-0000-4000-8000-000000000002',repeat('2',64),now()+interval '1 day'),
 ('aa300000-0000-4000-8000-000000000003','aa200000-0000-4000-8000-000000000001',repeat('3',64),now()+interval '1 day');
INSERT INTO public.enterprise_api_agent_grants(id,account_id,key_id,agent_name,action_code,category,max_amount_minor,currency,authority_reference,provisioned_by) VALUES
 ('aa400000-0000-4000-8000-000000000001','aa200000-0000-4000-8000-000000000001','aa300000-0000-4000-8000-000000000001','Agent A','erp.review','financial',100,'EUR','DOC-A','aa100000-0000-4000-8000-000000000001'),
 ('aa400000-0000-4000-8000-000000000002','aa200000-0000-4000-8000-000000000002','aa300000-0000-4000-8000-000000000002','Agent B','erp.review','financial',100,'EUR','DOC-B','aa100000-0000-4000-8000-000000000003');
-- Install candidate within rollback-only test after fixture adjustment.
\ir ../../docs/enterprise-agent-workforce.review.sql
SET LOCAL ROLE authenticated;
DO $$
DECLARE a uuid:='aa000000-0000-4000-8000-000000000001'; b uuid:='aa000000-0000-4000-8000-000000000002'; agent_a uuid:='aa400000-0000-4000-8000-000000000001'; agent_b uuid:='aa400000-0000-4000-8000-000000000002'; r jsonb;
BEGIN
 IF has_function_privilege('anon','public.enterprise_api_organization_agent_grants(uuid)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_organization_revoke_agent(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Anonymous access'; END IF;
 PERFORM set_config('request.jwt.claim.sub','aa100000-0000-4000-8000-000000000001',true);
 r:=public.enterprise_api_organization_agent_grants(a);
 IF jsonb_array_length(r)<>1 OR r->0->>'agent_name' IS DISTINCT FROM 'Agent A' OR r->0?'key_id' OR r->0?'key_digest' THEN RAISE EXCEPTION 'Unsafe agent listing: %',r; END IF;
 BEGIN
  PERFORM public.enterprise_api_organization_agent_grants(b);
  RAISE EXCEPTION 'Cross-org listing allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.enterprise_api_organization_revoke_agent(a,agent_b) OR public.enterprise_api_organization_revoke_agent(a,'aa300000-0000-4000-8000-000000000003') THEN RAISE EXCEPTION 'Foreign agent or standard credential revoked'; END IF;
 PERFORM set_config('request.jwt.claim.sub','aa100000-0000-4000-8000-000000000002',true);
 BEGIN
  PERFORM public.enterprise_api_organization_agent_grants(a);
  RAISE EXCEPTION 'Member listed agents';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.enterprise_api_organization_revoke_agent(a,agent_a);
  RAISE EXCEPTION 'Member revoked agent';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','aa100000-0000-4000-8000-000000000003',true);
 IF jsonb_array_length(public.enterprise_api_organization_agent_grants(b))<>1 THEN RAISE EXCEPTION 'Owner denied'; END IF;
 PERFORM set_config('request.jwt.claim.sub','aa100000-0000-4000-8000-000000000001',true);
 IF NOT public.enterprise_api_organization_revoke_agent(a,agent_a) THEN RAISE EXCEPTION 'Admin failed revoke'; END IF;
 IF public.enterprise_api_organization_revoke_agent(a,agent_a) THEN RAISE EXCEPTION 'Duplicate revoke'; END IF;
 r:=public.enterprise_api_organization_agent_grants(a);
 IF r->0->>'revoked_at' IS NULL THEN RAISE EXCEPTION 'Revocation missing from view'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.enterprise_api_keys WHERE id IN ('aa300000-0000-4000-8000-000000000002','aa300000-0000-4000-8000-000000000003') AND revoked_at IS NOT NULL)<>0 THEN RAISE EXCEPTION 'Unrelated key changed'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_audit_logs WHERE account_id='aa200000-0000-4000-8000-000000000001' AND actor_id='aa100000-0000-4000-8000-000000000001' AND action='key_revoked')<>1 THEN RAISE EXCEPTION 'Audit attribution incorrect'; END IF;
END $$;
ROLLBACK;
