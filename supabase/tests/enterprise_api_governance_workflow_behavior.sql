BEGIN;
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; d text; product text;
BEGIN
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('war_room','decision_ledger','decision_assurance','delegation_of_authority','evidence_identification');
 FOREACH d IN ARRAY ARRAY[repeat('a',64),repeat('b',64),repeat('c',64)] LOOP
  a:=gen_random_uuid();o:=gen_random_uuid();c:=gen_random_uuid();k:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic governance test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,d,now()+interval '1 day');
  FOREACH product IN ARRAY ARRAY['decision_ledger','war_room','decision_assurance','delegation_of_authority','evidence_identification'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,10,now()-interval '1 hour',now()+interval '1 day',100);
   IF NOT(d=repeat('c',64) AND product='decision_assurance') THEN INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,product); END IF;
  END LOOP;
  IF d=repeat('a',64) THEN
   INSERT INTO public.decision_governance_policies(id,organization_id,name,is_active,applicable_categories,min_independent_approvers,require_accountable_owner,require_supporting_evidence,require_outcome_commitments,require_risk_assessment,version_number)
   VALUES(gen_random_uuid(),o,'Review required',true,ARRAY['financial'],2,true,true,true,true,1);
   INSERT INTO public.decision_governance_policies(id,organization_id,name,is_active,applicable_categories,financial_threshold,financial_currency,min_independent_approvers,require_accountable_owner,require_supporting_evidence,require_outcome_commitments,require_risk_assessment,version_number)
   VALUES(gen_random_uuid(),o,'Threshold',true,ARRAY['financial'],1000,'EUR',0,false,false,false,false,1);
  END IF;
 END LOOP;
 FOR i IN 1..10 LOOP
  IF public.enterprise_api_reserve_request(repeat('b',64),'evidence_identification',gen_random_uuid())->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'quota fixture failed'; END IF;
 END LOOP;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; s jsonb; snap jsonb; req uuid:=gen_random_uuid(); denied uuid:=gen_random_uuid(); exhausted uuid:=gen_random_uuid(); did uuid; j public.enterprise_api_war_room_jobs%ROWTYPE; inp jsonb:='{"title":"Governed test","description":"No application user","category":"financial"}'; ev jsonb:='[{"statement":"A customer assertion","source_reference":"DOC-1"}]';
BEGIN
 IF has_function_privilege('authenticated','public.enterprise_api_start_governed_analysis(text,uuid,jsonb,jsonb)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_governance_preflight(uuid)','EXECUTE') THEN RAISE EXCEPTION 'RPC exposure'; END IF;
 r:=public.enterprise_api_start_governed_analysis(repeat('c',64),denied,inp,ev);
 IF r->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'missing scope accepted'; END IF;
 r:=public.enterprise_api_start_governed_analysis(repeat('b',64),exhausted,inp,ev);
 IF r->>'status' IS DISTINCT FROM 'quota_exceeded' OR EXISTS(SELECT 1 FROM public.workspaces WHERE api_registration_request_id IN (denied,exhausted)) OR EXISTS(SELECT 1 FROM public.enterprise_api_requests WHERE request_id IN (denied,exhausted)) THEN RAISE EXCEPTION 'quota failure not atomic: %',r; END IF;
 r:=public.enterprise_api_start_governed_analysis(repeat('a',64),req,inp,'[{"statement":"Claim","verification_status":"verified"}]');
 IF r->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'caller verification accepted'; END IF;
 r:=public.enterprise_api_start_governed_analysis(repeat('a',64),req,inp,ev);
 IF r->>'status' IS DISTINCT FROM 'running' OR r->>'workflow' IS DISTINCT FROM 'governance' THEN RAISE EXCEPTION 'workflow start failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid; snap:=r->'governance_preflight';
 IF snap->>'status' IS DISTINCT FROM 'review_required' OR snap->>'authorization_status' IS DISTINCT FROM 'not_evaluated' OR snap->>'min_independent_approvers' IS DISTINCT FROM '2' OR NOT (snap->'blockers' @> '[{"code":"FINANCIAL_INFO_MISSING"},{"code":"EVIDENCE_MISSING"},{"code":"ACCOUNTABLE_OWNER_MISSING"},{"code":"OUTCOME_COMMITMENTS_MISSING"},{"code":"RISK_ASSESSMENT_MISSING"},{"code":"INDEPENDENT_APPROVAL_REQUIRED"}]'::jsonb) THEN RAISE EXCEPTION 'incorrect governance snapshot: %',snap; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_claims WHERE workspace_id=did AND statement='A customer assertion' AND verification_status='not_verified' AND evidence_classification='unverified_claim') THEN RAISE EXCEPTION 'evidence provenance missing'; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_requests WHERE request_id=req)<>5 THEN RAISE EXCEPTION 'incorrect usage accounting'; END IF;
 IF public.enterprise_api_read_decision_analysis(repeat('b',64),req) IS NOT NULL THEN RAISE EXCEPTION 'foreign recovery'; END IF;
 s:=public.enterprise_api_read_decision_analysis(repeat('a',64),req);
 IF s->'governance_preflight' IS DISTINCT FROM snap THEN RAISE EXCEPTION 'snapshot recovery failed'; END IF;
 SELECT * INTO j FROM public.enterprise_api_claim_war_room_job();
 IF j.session_id IS DISTINCT FROM (r->>'session_id')::uuid OR j.input->>'context' NOT LIKE '%unverified claim%A customer assertion%' THEN RAISE EXCEPTION 'evidence not carried to analysis'; END IF;
 IF NOT public.enterprise_api_finish_war_room_job(j.session_id,j.claim_token,'{"synthesis":{"executive_summary":"Synthetic analysis"}}') THEN RAISE EXCEPTION 'completion failed'; END IF;
 s:=public.enterprise_api_read_session(repeat('a',64),'war_room',j.session_id);
 IF s->>'status' IS DISTINCT FROM 'completed' OR s->>'workflow' IS DISTINCT FROM 'governance' THEN RAISE EXCEPTION 'governed legacy session read failed: %',s; END IF;
 s:=public.enterprise_api_read_decision_analysis(repeat('a',64),req);
 IF s->>'status' IS DISTINCT FROM 'completed' OR s->'governance_preflight' IS DISTINCT FROM snap OR s->>'authorization_status' IS DISTINCT FROM 'not_evaluated' THEN RAISE EXCEPTION 'approval implied or snapshot lost'; END IF;
 r:=public.enterprise_api_read_decision_bundle(repeat('a',64),did,ARRAY['analysis','evidence_identification'],0,10,false);
 IF r->>'status' IS DISTINCT FROM 'unavailable' THEN RAISE EXCEPTION 'disabled governance snapshot returned'; END IF;
 r:=public.enterprise_api_read_decision_bundle(repeat('a',64),did,ARRAY['analysis','evidence_identification'],0,10,true);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->'sections'->'analysis'->>'status' IS DISTINCT FROM 'completed' OR r->'sections'->'analysis'->'governance_preflight' IS DISTINCT FROM snap OR r->'sections'->'evidence_identification'->'data'->'claims'->0->>'statement' IS DISTINCT FROM 'A customer assertion' THEN RAISE EXCEPTION 'governed bundle recovery failed: %',r; END IF;
-- Leave one claimed and one queued request for subsequent scope removal.
 r:=public.enterprise_api_start_governed_analysis(repeat('a',64),gen_random_uuid(),inp,'[]');
 IF r->>'status' IS DISTINCT FROM 'running' THEN RAISE EXCEPTION 'second job failed'; END IF;
 SELECT * INTO j FROM public.enterprise_api_claim_war_room_job();
 IF j.session_id IS DISTINCT FROM (r->>'session_id')::uuid THEN RAISE EXCEPTION 'second job not claimed'; END IF;
 r:=public.enterprise_api_start_governed_analysis(repeat('a',64),gen_random_uuid(),inp,'[]');
 IF r->>'status' IS DISTINCT FROM 'running' THEN RAISE EXCEPTION 'third job failed'; END IF;
END $$;
RESET ROLE;
DELETE FROM public.enterprise_api_key_scopes WHERE product_code='decision_assurance' AND key_id=(SELECT id FROM public.enterprise_api_keys WHERE key_digest=repeat('a',64));
SET LOCAL ROLE service_role;
DO $$
DECLARE req uuid; did uuid; sid uuid; j public.enterprise_api_war_room_jobs%ROWTYPE;
BEGIN
 IF EXISTS(SELECT 1 FROM public.enterprise_api_claim_war_room_job()) THEN RAISE EXCEPTION 'revoked governance scope still claimed'; END IF;
 SELECT * INTO j FROM public.enterprise_api_war_room_jobs WHERE state='claimed';
 IF j.session_id IS NULL OR NOT public.enterprise_api_finish_war_room_job(j.session_id,j.claim_token,'{"synthesis":{"executive_summary":"Late result"}}') THEN RAISE EXCEPTION 'late worker completion failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.decision_events WHERE event_type='agent_analysis' AND payload->>'session_id'=j.session_id::text) THEN RAISE EXCEPTION 'revoked scope published late result'; END IF;
 FOR req IN SELECT w.api_registration_request_id FROM public.workspaces w JOIN public.enterprise_api_keys k ON k.account_id=w.api_origin_account_id WHERE k.key_digest=repeat('a',64) LOOP
  IF public.enterprise_api_read_decision_analysis(repeat('a',64),req) IS NOT NULL THEN RAISE EXCEPTION 'revoked governance scope still reads'; END IF;
  SELECT id INTO did FROM public.workspaces WHERE api_registration_request_id=req;
  SELECT id INTO sid FROM public.enterprise_api_war_room_sessions WHERE decision_id=did;
  IF public.enterprise_api_read_session(repeat('a',64),'war_room',sid) IS NOT NULL THEN RAISE EXCEPTION 'revoked governance scope still reads legacy session'; END IF;
  IF public.enterprise_api_read_decision_bundle(repeat('a',64),did,ARRAY['analysis'],0,10,true) IS NOT NULL THEN RAISE EXCEPTION 'revoked governance scope still reads bundle'; END IF;
 END LOOP;
END $$;
RESET ROLE;
ROLLBACK;
