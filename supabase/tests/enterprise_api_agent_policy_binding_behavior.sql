BEGIN;
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; product text; i integer;
BEGIN
 INSERT INTO public.admins(id) VALUES('10000000-0000-4000-8000-000000000001');
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','decision_assurance','delegation_of_authority','evidence_verification');
 FOR i IN 1..2 LOOP
  a:=('20000000-0000-4000-8000-00000000000'||i)::uuid;o:=gen_random_uuid();c:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic policy binding test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  FOREACH product IN ARRAY ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,CASE WHEN product='evidence_verification' THEN 5 ELSE 100 END,now()-interval '1 hour',now()+interval '1 day',100);
  END LOOP;
  INSERT INTO public.decision_governance_policies(id,organization_id,name,is_active,applicable_categories,min_independent_approvers,require_accountable_owner,require_supporting_evidence,require_outcome_commitments,require_risk_assessment,version_number)
  VALUES(gen_random_uuid(),o,'Synthetic policy',true,ARRAY['financial'],2,false,true,false,false,1);
 END LOOP;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE a uuid:='20000000-0000-4000-8000-000000000001'; b uuid:='20000000-0000-4000-8000-000000000002'; scopes text[]:=ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification']; grant_data jsonb:='{"agent_name":"Procurement agent","action_code":"erp.purchase_order.create","category":"financial","max_amount_minor":10000,"currency":"EUR","authority_reference":"Customer delegation DOC-1"}'; r jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_action_policy_bindings','SELECT') OR has_function_privilege('authenticated','public.enterprise_api_request_bound_action(text,uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_read_bound_action(text,uuid)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_action_policy_inputs(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Binding RPC or table exposure'; END IF;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 r:=public.enterprise_api_issue_agent_key(a,repeat('a',64),now()+interval '12 hours',scopes,NULL,grant_data);
 IF r->>'agent_id' IS NULL THEN RAISE EXCEPTION 'Agent issuance failed'; END IF;
 PERFORM public.enterprise_api_issue_agent_key(b,repeat('b',64),now()+interval '12 hours',scopes,NULL,grant_data);
 PERFORM public.enterprise_api_issue_agent_key(a,repeat('d',64),now()+interval '12 hours',ARRAY['decision_ledger','decision_assurance','delegation_of_authority'],NULL,grant_data);
 PERFORM public.enterprise_api_issue_evidence_reviewer(a,repeat('c',64),now()+interval '12 hours','Reviewer','Delegation DOC-1');
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE did uuid; cid uuid:='30000000-0000-4000-8000-000000000001'; req uuid:='40000000-0000-4000-8000-000000000001'; r jsonb; s jsonb; inp jsonb; action jsonb:=jsonb_build_object('action_code','erp.purchase_order.create','amount_minor',10000,'currency','EUR','external_reference','PO-1','action_digest',repeat('f',64));
BEGIN
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test","description":"No application user","category":"financial"}');
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Registration failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 INSERT INTO public.decision_claims(id,workspace_id,claim_code,statement,claim_type,evidence_refs,assumptions,verification_status,source_reference,evidence_classification) VALUES(cid,did,'C-1','A customer assertion','opinion','[]','[]','not_verified','DOC-1','unverified_claim');
 IF public.enterprise_api_request_bound_action(repeat('b',64),req,did,action) IS NOT NULL OR public.enterprise_api_request_bound_action(repeat('d',64),req,did,action) IS NOT NULL THEN RAISE EXCEPTION 'Foreign or missing scope accepted'; END IF;
 s:=public.enterprise_api_evidence_claim_snapshot('20000000-0000-4000-8000-000000000001',did,cid);
 inp:=jsonb_build_object('claim_digest',s->>'claim_digest','verdict','supported','source_reference','Independent document','rationale','Compared against an independent source');
 r:=public.enterprise_api_record_evidence_review(repeat('c',64),gen_random_uuid(),did,cid,inp);
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'Review failed: %',r; END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),req,did,action);
 IF r->>'status' IS DISTINCT FROM 'review_required' OR r->>'execution_allowed' IS DISTINCT FROM 'false' OR r->'policy_binding'->>'gate_status' IS DISTINCT FROM 'review_required'
 OR r->'policy_binding'->>'required_approver_count' IS DISTINCT FROM '2' OR r->'policy_binding'->>'supported_claim_count' IS DISTINCT FROM '1'
 OR NOT(r->'policy_binding'->'blockers' @> '[{"code":"EVIDENCE_MISSING"},{"code":"INDEPENDENT_APPROVAL_REQUIRED"},{"code":"INDEPENDENT_SOURCE_TRUST_UNESTABLISHED"},{"code":"EXTERNAL_ACTION_NOT_INDEPENDENTLY_VERIFIED"},{"code":"BINDING_APPROVAL_NOT_GRANTED"}]') THEN RAISE EXCEPTION 'Incorrect bound policy: %',r; END IF;
 s:=public.enterprise_api_read_bound_action(repeat('a',64),req);
 IF s IS DISTINCT FROM r OR s->>'matches_current_inputs' IS DISTINCT FROM 'true' OR public.enterprise_api_read_bound_action(repeat('b',64),req) IS NOT NULL OR public.enterprise_api_read_bound_action(repeat('d',64),req) IS NOT NULL THEN RAISE EXCEPTION 'Binding read isolation or consistency: %',s; END IF;
 IF public.enterprise_api_read_action_request(repeat('a',64),req)?'policy_binding' THEN RAISE EXCEPTION 'Legacy read exposed bound data'; END IF;
 IF public.enterprise_api_request_bound_action(repeat('a',64),req,did,action)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate bound submission'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id=req)<>3 OR (SELECT count(*) FROM public.enterprise_api_action_policy_bindings)<>1 OR (SELECT count(*) FROM public.decision_events WHERE workspace_id=did AND payload->>'action'='api_action_policy_bound')<>1 THEN RAISE EXCEPTION 'Bound atomic usage or audit incorrect'; END IF;
END $$;
RESET ROLE;
-- In-place edits must invalidate the binding even when a policy version number
-- was not changed by a fixture. The original captured policy stays immutable.
UPDATE public.decision_governance_policies SET min_independent_approvers=3 WHERE organization_id=(SELECT organization_id FROM public.enterprise_accounts WHERE id='20000000-0000-4000-8000-000000000001');
SET LOCAL ROLE service_role;
DO $$
DECLARE req uuid:='40000000-0000-4000-8000-000000000001'; r jsonb;
BEGIN
 r:=public.enterprise_api_read_bound_action(repeat('a',64),req);
 IF r->>'matches_current_inputs' IS DISTINCT FROM 'false' OR r->'policy_binding'->>'required_approver_count' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'Policy change rewrote or did not invalidate binding: %',r; END IF;
END $$;
RESET ROLE;
UPDATE public.decision_governance_policies SET min_independent_approvers=2 WHERE organization_id=(SELECT organization_id FROM public.enterprise_accounts WHERE id='20000000-0000-4000-8000-000000000001');
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('c',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE req uuid:='40000000-0000-4000-8000-000000000001'; did uuid; r jsonb; action jsonb:=jsonb_build_object('action_code','erp.purchase_order.create','amount_minor',10000,'currency','EUR','external_reference','PO-1','action_digest',repeat('f',64));
BEGIN
 r:=public.enterprise_api_read_bound_action(repeat('a',64),req);
 IF r->>'matches_current_inputs' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Reviewer revocation did not invalidate binding'; END IF;
 did:=(r->>'decision_id')::uuid;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),gen_random_uuid(),did,action);
 IF r->'policy_binding'->>'supported_claim_count' IS DISTINCT FROM '0' OR NOT(r->'policy_binding'->'blockers' @> '[{"code":"CURRENT_SUPPORTED_ATTESTATION_MISSING"}]') THEN RAISE EXCEPTION 'Revoked reviewer support counted: %',r; END IF;
END $$;
RESET ROLE;
-- A reviewer can be active again for this synthetic test alone. Contradictions
-- cannot be erased by issuing another support or by revoking a reviewer.
UPDATE public.enterprise_api_keys SET revoked_at=NULL WHERE key_digest=repeat('c',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE cid uuid:='30000000-0000-4000-8000-000000000001'; did uuid; req uuid:=gen_random_uuid(); deny_req uuid:='40000000-0000-4000-8000-000000000002'; r jsonb; s jsonb; action jsonb:=jsonb_build_object('action_code','erp.purchase_order.create','amount_minor',10000,'currency','EUR','external_reference','PO-1','action_digest',repeat('f',64));
BEGIN
 SELECT workspace_id INTO did FROM public.decision_claims WHERE id=cid;
 s:=public.enterprise_api_evidence_claim_snapshot('20000000-0000-4000-8000-000000000001',did,cid);
 r:=public.enterprise_api_record_evidence_review(repeat('c',64),req,did,cid,jsonb_build_object('claim_digest',s->>'claim_digest','verdict','contradicted','source_reference','Contrary document','rationale','Source contradicted claim'));
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'Contradiction fixture failed: %',r; END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),deny_req,did,action);
 IF r->'policy_binding'->>'gate_status' IS DISTINCT FROM 'denied' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Contradiction not denied: %',r; END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),gen_random_uuid(),did,action);
 IF r->>'status' IS DISTINCT FROM 'quota_exceeded' OR (SELECT count(*) FROM public.enterprise_api_action_policy_bindings)<>3 OR (SELECT count(*) FROM public.enterprise_api_action_requests)<>3 THEN RAISE EXCEPTION 'Evidence quota failed or partial authorization persisted: %',r; END IF;
END $$;
RESET ROLE;
UPDATE public.decision_claims SET statement='Changed claim' WHERE id='30000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$
DECLARE req uuid:='40000000-0000-4000-8000-000000000002'; r jsonb;
BEGIN
 r:=public.enterprise_api_read_bound_action(repeat('a',64),req);
 IF r->>'matches_current_inputs' IS DISTINCT FROM 'false' OR r->'policy_binding'->>'gate_status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'Claim edit hid historical denial: %',r; END IF;
END $$;
RESET ROLE;
DELETE FROM public.enterprise_api_key_scopes WHERE product_code='evidence_verification' AND key_id=(SELECT id FROM public.enterprise_api_keys WHERE key_digest=repeat('a',64));
SET LOCAL ROLE service_role;
DO $$
BEGIN
 IF public.enterprise_api_read_bound_action(repeat('a',64),'40000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'Revoked evidence scope permitted bound read'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
