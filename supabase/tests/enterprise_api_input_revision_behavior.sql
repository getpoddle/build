BEGIN;
ALTER TABLE public.organization_members ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';
\ir ../../docs/enterprise-agent-human-review.review.sql
DO $$
DECLARE a uuid:='91000000-0000-4000-8000-000000000001'; org uuid:='92000000-0000-4000-8000-000000000001'; c uuid:=gen_random_uuid(); product text;
BEGIN
 INSERT INTO public.admins(id) VALUES('93000000-0000-4000-8000-000000000001');
 INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic approval account','active',org),('91000000-0000-4000-8000-000000000002','Foreign','active','92000000-0000-4000-8000-000000000002');
 INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
 INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,org,c,'active',current_date-1,current_date+30);
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','decision_assurance','delegation_of_authority','evidence_verification');
 FOREACH product IN ARRAY ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification'] LOOP
  INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,100,now()-interval '1 hour',now()+interval '1 day',100);
 END LOOP;
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES
 (org,'93000000-0000-4000-8000-000000000001','admin'),
 (org,'93000000-0000-4000-8000-000000000002','member'),
 (org,'93000000-0000-4000-8000-000000000003','member'),
 (org,'93000000-0000-4000-8000-000000000004','member'),
 (org,'93000000-0000-4000-8000-000000000005','admin'),
 ('92000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000006','owner');
 INSERT INTO public.decision_governance_policies(id,organization_id,name,is_active,applicable_categories,min_independent_approvers,require_accountable_owner,require_supporting_evidence,require_outcome_commitments,require_risk_assessment,version_number,designated_authorities)
 VALUES('94000000-0000-4000-8000-000000000001',org,'Synthetic dual review policy',true,ARRAY['financial'],2,false,false,false,false,1,ARRAY['93000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000003']::uuid[]);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_bound_human_reviews','SELECT') OR has_table_privilege('authenticated','public.enterprise_api_bound_human_reviews','INSERT')
 OR has_function_privilege('authenticated','public.enterprise_api_record_bound_human_review(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_list_bound_human_reviews(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Human review RPC or table exposed'; END IF;
 PERFORM set_config('request.jwt.claim.sub','93000000-0000-4000-8000-000000000001',true);
 r:=public.enterprise_api_issue_agent_key('91000000-0000-4000-8000-000000000001',repeat('a',64),now()+interval '12 hours',ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification'],NULL,'{"agent_name":"Procurement agent","action_code":"erp.purchase_order.create","category":"financial","max_amount_minor":10000,"currency":"EUR","authority_reference":"DOC-1"}');
 IF r->>'agent_id' IS NULL THEN RAISE EXCEPTION 'Agent issuance failed';END IF;
END $$;
RESET ROLE;
-- Verify private counter writes cannot be forged, rolled back or read by a tenant.
DO $$
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_input_revisions','SELECT')
 OR has_table_privilege('anon','public.enterprise_api_input_revisions','SELECT')
 OR has_table_privilege('service_role','public.enterprise_api_input_revisions','UPDATE')
 OR has_table_privilege('service_role','public.enterprise_api_input_revisions','INSERT')
 OR has_table_privilege('service_role','public.enterprise_api_input_revisions','DELETE')
 OR has_table_privilege('service_role','public.enterprise_api_input_revisions','TRUNCATE')
 OR has_function_privilege('authenticated','public.enterprise_api_advance_input_revision()','EXECUTE')
 OR has_function_privilege('service_role','public.enterprise_api_advance_input_revision()','EXECUTE')
 OR has_function_privilege('anon','public.enterprise_api_input_revision_snapshot(uuid,uuid,uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'Revision state can be accessed or forged by an untrusted role';
 END IF;
END $$;
-- Synthetic helper functions run as service_role (invoker), with no production grants.
CREATE FUNCTION public.test_revision_request(p_request uuid,p_decision uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE d uuid:=p_decision; r jsonb; aid uuid;
BEGIN
 IF d IS NULL THEN
  SELECT (public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test monotonic invalidation","description":"No application owner","category":"financial"}')->>'decision_id')::uuid INTO d;
 END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),p_request,d,'{"action_code":"erp.purchase_order.create","amount_minor":10000,"currency":"EUR","external_reference":"PO-1","action_digest":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}');
 aid:=(r->>'authorization_id')::uuid;
 IF aid IS NULL OR r->>'matches_current_inputs' IS DISTINCT FROM 'true' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Fresh request failed: %',r; END IF;
 RETURN d;
END $$;
CREATE FUNCTION public.test_revision_assert(p_request uuid,p_matches boolean,p_approval_count integer DEFAULT 0,p_recorded_count integer DEFAULT 0)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE r jsonb; s jsonb;
BEGIN
 r:=public.enterprise_api_read_bound_action_with_human_review(repeat('a',64),p_request);
 s:=r->'human_review';
 IF r IS NULL OR (r->>'matches_current_inputs')::boolean IS DISTINCT FROM p_matches OR (s->>'matches_current_inputs')::boolean IS DISTINCT FROM p_matches
 OR (s->>'current_approval_count')::int IS DISTINCT FROM p_approval_count OR (s->>'recorded_review_count')::int IS DISTINCT FROM p_recorded_count
 OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR s->>'approval_status' IS DISTINCT FROM 'not_granted'
 OR (NOT p_matches AND s->>'status' IS DISTINCT FROM 'stale') THEN RAISE EXCEPTION 'Revision match expectation %: %',p_matches,r; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE request uuid:='96000000-0000-4000-8000-000000000001'; d uuid; aid uuid; hash text; r jsonb;
BEGIN
 d:=public.test_revision_request(request);
 SELECT id INTO aid FROM public.enterprise_api_action_requests WHERE request_id=request;
 SELECT input_digest INTO hash FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=aid;
 r:=public.enterprise_api_record_bound_human_review('93000000-0000-4000-8000-000000000002',aid,hash,'approve','Reviewed action');
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'Approval receipt failed: %',r; END IF;
 r:=public.enterprise_api_record_bound_human_review('93000000-0000-4000-8000-000000000003',aid,hash,'approve','Reviewed action independently');
 IF r->'human_review'->>'status' IS DISTINCT FROM 'required_reviews_recorded' THEN RAISE EXCEPTION 'Review completion failed: %',r; END IF;
 PERFORM public.test_revision_assert(request,true,2,2);
END $$;
RESET ROLE;
-- No-op row mutation; foreign account/org; unrelated product; rolled-back
-- policy change: none should invalidate.
UPDATE public.decision_governance_policies SET name=name WHERE organization_id='92000000-0000-4000-8000-000000000001';
UPDATE public.enterprise_accounts SET legal_company_name='Changed foreign account' WHERE id='91000000-0000-4000-8000-000000000002';
UPDATE public.organization_members SET role='admin' WHERE organization_id='92000000-0000-4000-8000-000000000002';
UPDATE public.enterprise_api_products SET display_name=display_name||' (unrelated test)' WHERE code='war_room';
DO $$ BEGIN
 BEGIN
  UPDATE public.decision_governance_policies SET min_independent_approvers=4 WHERE organization_id='92000000-0000-4000-8000-000000000001';
  RAISE SQLSTATE 'PD010';
 EXCEPTION WHEN SQLSTATE 'PD010' THEN NULL;
 END;
END $$;
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000001',true,2,2);
-- A new decision in the same organization is not a mutation of this decision.
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000099');
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000001',true,2,2);
RESET ROLE;

-- Policy change then byte-for-byte restoration.
UPDATE public.decision_governance_policies SET min_independent_approvers=3 WHERE organization_id='92000000-0000-4000-8000-000000000001';
UPDATE public.decision_governance_policies SET min_independent_approvers=2 WHERE organization_id='92000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000001',false,0,2);

DO $$
DECLARE aid uuid; d text; r jsonb;
BEGIN
 SELECT id INTO aid FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
 SELECT input_digest INTO d FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=aid;
 r:=public.enterprise_api_record_bound_human_review('93000000-0000-4000-8000-000000000002',aid,d,'approve','Old captured review');
 IF r->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Historical binding accepted a review: %',r; END IF;
END $$;
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000002',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000002',true);
RESET ROLE;

-- Membership change then restoration.
UPDATE public.organization_members SET role='admin' WHERE user_id='93000000-0000-4000-8000-000000000003';
UPDATE public.organization_members SET role='member' WHERE user_id='93000000-0000-4000-8000-000000000003';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000002',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000003',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000003',true);
RESET ROLE;

-- Source insert and delete (the same evidence state).
INSERT INTO public.domain_owners(workspace_id,category_key,owner_user_id) SELECT decision_id,'financial','93000000-0000-4000-8000-000000000004' FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
DELETE FROM public.domain_owners WHERE owner_user_id='93000000-0000-4000-8000-000000000004';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000003',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000004',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000004',true);
RESET ROLE;

-- Credential revoke and restore.
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('a',64);
UPDATE public.enterprise_api_keys SET revoked_at=NULL WHERE key_digest=repeat('a',64);
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000004',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000005',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000005',true);
RESET ROLE;

-- Licence suspend and restore.
UPDATE public.enterprise_licences SET status='suspended' WHERE account_id='91000000-0000-4000-8000-000000000001';
UPDATE public.enterprise_licences SET status='active' WHERE account_id='91000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000005',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000006',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000006',true);
RESET ROLE;

-- Scope removal and re-add.
DELETE FROM public.enterprise_api_key_scopes WHERE product_code='evidence_verification' AND key_id=(SELECT id FROM public.enterprise_api_keys WHERE key_digest=repeat('a',64));
INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) SELECT id,account_id,'evidence_verification' FROM public.enterprise_api_keys WHERE key_digest=repeat('a',64);
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000006',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000007',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000007',true);
RESET ROLE;

-- Entitlement suspension and restore.
UPDATE public.enterprise_api_entitlements SET enabled=false WHERE account_id='91000000-0000-4000-8000-000000000001' AND product_code='decision_assurance';
UPDATE public.enterprise_api_entitlements SET enabled=true WHERE account_id='91000000-0000-4000-8000-000000000001' AND product_code='decision_assurance';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000007',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000008',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000008',true);
RESET ROLE;

-- Required global product runtime change and restore.
UPDATE public.enterprise_api_products SET runtime_ready=false,enabled=false WHERE code='evidence_verification';
UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code='evidence_verification';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000008',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000009',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000009',true);
RESET ROLE;

-- In-place action edit and restoration.
UPDATE public.enterprise_api_action_requests SET proposed_action=proposed_action||'{"external_reference":"PO-2"}' WHERE request_id='96000000-0000-4000-8000-000000000009';
UPDATE public.enterprise_api_action_requests SET proposed_action=proposed_action||'{"external_reference":"PO-1"}' WHERE request_id='96000000-0000-4000-8000-000000000009';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000009',false,0,0);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000010',decision_id) FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000010',true);
RESET ROLE;

-- A claim edit or a reviewer credential revocation must also invalidate the
-- exact snapshot even after original content and credentials are restored.
INSERT INTO public.decision_claims(id,workspace_id,claim_code,statement,claim_type,evidence_refs,assumptions,verification_status,source_reference,evidence_classification)
 SELECT '97000000-0000-4000-8000-000000000001',decision_id,'C-1','Original claim','opinion','[]','[]','not_verified','DOC-1','unverified_claim'
 FROM public.enterprise_api_action_requests WHERE request_id='96000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT public.enterprise_api_issue_evidence_reviewer('91000000-0000-4000-8000-000000000001',repeat('c',64),now()+interval '12 hours','Reviewer','DOC-1');
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE did uuid; cid uuid:='97000000-0000-4000-8000-000000000001'; s jsonb; r jsonb;
BEGIN
 SELECT workspace_id INTO did FROM public.decision_claims WHERE id=cid;
 s:=public.enterprise_api_evidence_claim_snapshot('91000000-0000-4000-8000-000000000001',did,cid);
 r:=public.enterprise_api_record_evidence_review(repeat('c',64),gen_random_uuid(),did,cid,jsonb_build_object('claim_digest',s->>'claim_digest','verdict','supported','source_reference','Independent document','rationale','Compared with document'));
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'Reviewer attestation failed: %',r; END IF;
 PERFORM public.test_revision_request('96000000-0000-4000-8000-000000000011',did);
 PERFORM public.test_revision_assert('96000000-0000-4000-8000-000000000011',true);
END $$;
RESET ROLE;
UPDATE public.decision_claims SET statement='Changed claim' WHERE id='97000000-0000-4000-8000-000000000001';
UPDATE public.decision_claims SET statement='Original claim' WHERE id='97000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000011',false);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000012',workspace_id) FROM public.decision_claims WHERE id='97000000-0000-4000-8000-000000000001';
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('c',64);
UPDATE public.enterprise_api_keys SET revoked_at=NULL WHERE key_digest=repeat('c',64);
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000012',false);
SELECT public.test_revision_request('96000000-0000-4000-8000-000000000013',workspace_id) FROM public.decision_claims WHERE id='97000000-0000-4000-8000-000000000001';
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000013',true);
RESET ROLE;

-- Historical recommendations are still retained after several fresh requests.
SET LOCAL ROLE service_role;
SELECT public.test_revision_assert('96000000-0000-4000-8000-000000000001',false,0,2);
RESET ROLE;
ROLLBACK;
