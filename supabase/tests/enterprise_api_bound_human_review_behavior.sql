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
SET LOCAL ROLE service_role;
DO $$
DECLARE did uuid; aid uuid; d text; req uuid:='95000000-0000-4000-8000-000000000001'; a2 uuid; a3 uuid; b2 text; b3 text; r jsonb; s jsonb;
 u1 uuid:='93000000-0000-4000-8000-000000000002'; u2 uuid:='93000000-0000-4000-8000-000000000003'; outsider uuid:='93000000-0000-4000-8000-000000000006'; org_admin uuid:='93000000-0000-4000-8000-000000000005'; member uuid:='93000000-0000-4000-8000-000000000004';
 org uuid:='92000000-0000-4000-8000-000000000001';
 action jsonb:=jsonb_build_object('action_code','erp.purchase_order.create','amount_minor',10000,'currency','EUR','external_reference','PO-1','action_digest',repeat('f',64));
BEGIN
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test","description":"No application owner","category":"financial"}');
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Registration failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),req,did,action);
 aid:=(r->>'authorization_id')::uuid;d:=r->'policy_binding'->>'binding_digest';
 s:=public.enterprise_api_bound_human_review_summary(aid);
 IF s->>'status' IS DISTINCT FROM 'pending_review' OR s->>'required_review_count' IS DISTINCT FROM '2' OR s->>'eligible_designated_count' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'Initial review status %',s;END IF;
 IF public.enterprise_api_record_bound_human_review(outsider,aid,d,'approve','Foreign') IS NOT NULL OR public.enterprise_api_record_bound_human_review(member,aid,d,'approve','Not designated') IS NOT NULL OR public.enterprise_api_record_bound_human_review(org_admin,aid,d,'approve','Admin cannot approve') IS NOT NULL THEN RAISE EXCEPTION 'Unauthorized human approval'; END IF;
 IF public.enterprise_api_list_bound_human_reviews(outsider,org) IS NOT NULL OR public.enterprise_api_list_bound_human_reviews(member,org) IS NOT NULL OR jsonb_array_length(public.enterprise_api_list_bound_human_reviews(member,NULL)->'reviews')<>0 THEN RAISE EXCEPTION 'Foreign or ordinary member listed review'; END IF;
 r:=public.enterprise_api_list_bound_human_reviews(u1,NULL);
 IF jsonb_array_length(r->'reviews')<>1 OR r->'reviews'->0->>'can_approve' IS DISTINCT FROM 'true' OR r->'reviews'->0?'input_snapshot' THEN RAISE EXCEPTION 'Designated inbox: %',r;END IF;
 r:=public.enterprise_api_list_bound_human_reviews(org_admin,org);
 IF r->'reviews'->0->>'can_approve' IS DISTINCT FROM 'false' OR r->'reviews'->0->>'can_escalate' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Admin privileges: %',r; END IF;
 IF public.enterprise_api_record_bound_human_review(u1,aid,repeat('b',64),'approve','Wrong digest')->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Stale hash accepted'; END IF;
 r:=public.enterprise_api_record_bound_human_review(u1,aid,d,'approve','Reviewed exact action');
 IF r->>'status' IS DISTINCT FROM 'recorded' OR r->'human_review'->>'current_approval_count' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'First receipt: %',r; END IF;
 IF public.enterprise_api_record_bound_human_review(u1,aid,d,'approve','Repeated')->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate reviewer counted';END IF;
 r:=public.enterprise_api_record_bound_human_review(u2,aid,d,'approve','Second independent identity');
 IF r->'human_review'->>'status' IS DISTINCT FROM 'required_reviews_recorded' OR r->'human_review'->>'approval_status' IS DISTINCT FROM 'not_granted' OR r->>'execution_allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Review completion does not grant execution: %',r; END IF;
 r:=public.enterprise_api_read_bound_action_with_human_review(repeat('a',64),req);
 IF r->>'status' IS DISTINCT FROM 'review_required' OR r->>'approval_status' IS DISTINCT FROM 'not_granted' OR r->'human_review'->>'status' IS DISTINCT FROM 'required_reviews_recorded' OR r->'human_review'?'reviewer_id' OR r->'human_review'?'rationale' THEN RAISE EXCEPTION 'Agent projection: %',r; END IF;
 IF public.enterprise_api_read_bound_action_with_human_review(repeat('c',64),req) IS NOT NULL THEN RAISE EXCEPTION 'Foreign agent read';END IF;
 IF (SELECT count(*) FROM public.decision_events WHERE workspace_id=did AND payload->>'action'='api_bound_human_review')<>2 THEN RAISE EXCEPTION 'Receipts not audited'; END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),'95000000-0000-4000-8000-000000000002',did,action);
 a2:=(r->>'authorization_id')::uuid;b2:=r->'policy_binding'->>'binding_digest';
 r:=public.enterprise_api_record_bound_human_review(org_admin,a2,b2,'escalate','Needs authority review');
 IF r->'human_review'->>'status' IS DISTINCT FROM 'escalation_required' OR public.enterprise_api_record_bound_human_review(u1,a2,b2,'approve','Try after escalation')->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Escalation can be overridden: %',r; END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),'95000000-0000-4000-8000-000000000003',did,action);
 a3:=(r->>'authorization_id')::uuid;b3:=r->'policy_binding'->>'binding_digest';
 r:=public.enterprise_api_record_bound_human_review(u1,a3,b3,'reject','Commercial terms unsupported');
 IF r->'human_review'->>'status' IS DISTINCT FROM 'rejected' OR public.enterprise_api_record_bound_human_review(u2,a3,b3,'approve','Attempt override')->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Rejection can be overridden: %',r;END IF;
 r:=public.enterprise_api_request_bound_action(repeat('a',64),'95000000-0000-4000-8000-000000000004',did,action||'{"amount_minor":10001}'::jsonb);
 IF public.enterprise_api_record_bound_human_review(u1,(r->>'authorization_id')::uuid,r->'policy_binding'->>'binding_digest','approve','Attempt deny override')->>'status' IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'Denied action approval'; END IF;
END $$;
RESET ROLE;
-- Membership change invalidates all recommendations for the binding; history remains.
UPDATE public.organization_members SET role='admin' WHERE user_id='93000000-0000-4000-8000-000000000003';
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb;
BEGIN
 r:=public.enterprise_api_read_bound_action_with_human_review(repeat('a',64),'95000000-0000-4000-8000-000000000001');
 IF r->'human_review'->>'current_approval_count' IS DISTINCT FROM '0' OR r->'human_review'->>'status' IS DISTINCT FROM 'stale' OR r->'human_review'->>'recorded_review_count' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'Membership change not detected: %',r; END IF;
END $$;
RESET ROLE;
-- A materially edited policy makes every prior receipt historical.
UPDATE public.decision_governance_policies SET min_independent_approvers=3 WHERE id='94000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; did uuid; s jsonb; act jsonb;
BEGIN
 r:=public.enterprise_api_read_bound_action_with_human_review(repeat('a',64),'95000000-0000-4000-8000-000000000001');
 IF r->'human_review'->>'status' IS DISTINCT FROM 'stale' OR r->'human_review'->>'current_approval_count' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'Policy change not detected: %',r;END IF;
 IF public.enterprise_api_record_bound_human_review('93000000-0000-4000-8000-000000000002',(r->>'authorization_id')::uuid,r->'policy_binding'->>'binding_digest','approve','Old digest')->>'status' IS DISTINCT FROM 'stale' THEN RAISE EXCEPTION 'Stale review write accepted'; END IF;
 did:=(r->>'decision_id')::uuid;act:=r->'proposed_action';
 s:=public.enterprise_api_request_bound_action(repeat('a',64),'95000000-0000-4000-8000-000000000005',did,act);
 r:=public.enterprise_api_bound_human_review_summary((s->>'authorization_id')::uuid);
 IF r->>'status' IS DISTINCT FROM 'escalation_required' OR r->>'required_review_count' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'Insufficient designated reviewer escalation: %',r; END IF;
END $$;
RESET ROLE;
-- Explicitly disqualify one designated reviewer as grant provisioner and one
-- as accountable domain owner. Neither can record approval.
UPDATE public.decision_governance_policies SET min_independent_approvers=2,designated_authorities=ARRAY['93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000002']::uuid[] WHERE id='94000000-0000-4000-8000-000000000001';
INSERT INTO public.domain_owners(workspace_id,category_key,owner_user_id) SELECT decision_id,'financial','93000000-0000-4000-8000-000000000002' FROM public.enterprise_api_action_requests WHERE request_id='95000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; id uuid; d text;
BEGIN
 SELECT public.enterprise_api_request_bound_action(repeat('a',64),'95000000-0000-4000-8000-000000000006',decision_id,proposed_action) INTO r FROM public.enterprise_api_action_requests WHERE request_id='95000000-0000-4000-8000-000000000001';
 id:=(r->>'authorization_id')::uuid;d:=r->'policy_binding'->>'binding_digest';
 IF public.enterprise_api_bound_human_review_summary(id)->>'eligible_designated_count' IS DISTINCT FROM '0' OR
 public.enterprise_api_record_bound_human_review('93000000-0000-4000-8000-000000000001',id,d,'approve','Provisioner') IS NOT NULL OR
 public.enterprise_api_record_bound_human_review('93000000-0000-4000-8000-000000000002',id,d,'approve','Owner') IS NOT NULL THEN RAISE EXCEPTION 'Conflict of interest allowed'; END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('a',64);
SET LOCAL ROLE service_role;
DO $$ DECLARE id uuid; BEGIN
 SELECT r.id INTO id FROM public.enterprise_api_action_requests r WHERE request_id='95000000-0000-4000-8000-000000000001';
 IF public.enterprise_api_read_bound_action_with_human_review(repeat('a',64),'95000000-0000-4000-8000-000000000001') IS NOT NULL OR public.enterprise_api_bound_human_review_summary(id)->>'status' IS DISTINCT FROM 'inactive_credential' THEN RAISE EXCEPTION 'Revoked agent remained usable'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
