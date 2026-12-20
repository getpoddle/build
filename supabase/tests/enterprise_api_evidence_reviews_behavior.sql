BEGIN;
DO $$
DECLARE a uuid; o uuid; c uuid; k uuid; product text; i integer;
BEGIN
 INSERT INTO public.admins(id) VALUES('10000000-0000-4000-8000-000000000001');
 UPDATE public.enterprise_api_products SET runtime_ready=true,enabled=true WHERE code IN ('decision_ledger','evidence_verification');
 FOR i IN 1..2 LOOP
  a:=('20000000-0000-4000-8000-00000000000'||i)::uuid;o:=gen_random_uuid();c:=gen_random_uuid();k:=gen_random_uuid();
  INSERT INTO public.enterprise_accounts(id,legal_company_name,status,organization_id) VALUES(a,'Synthetic review test','active',o);
  INSERT INTO public.enterprise_contracts(id,account_id,status,start_date,end_date) VALUES(c,a,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_licences(account_id,organization_id,contract_id,status,access_start,access_end) VALUES(a,o,c,'active',current_date-1,current_date+30);
  INSERT INTO public.enterprise_api_keys(id,account_id,key_digest,expires_at) VALUES(k,a,repeat(CASE WHEN i=1 THEN 'a' ELSE 'b' END,64),now()+interval '1 day');
  FOREACH product IN ARRAY ARRAY['decision_ledger','evidence_verification'] LOOP
   INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute) VALUES(a,c,product,true,CASE WHEN product='evidence_verification' THEN 5 ELSE 10 END,now()-interval '1 hour',now()+interval '1 day',100);
   INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) VALUES(k,a,product);
  END LOOP;
 END LOOP;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE a uuid:='20000000-0000-4000-8000-000000000001'; r jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_api_evidence_reviews','SELECT') OR has_table_privilege('anon','public.enterprise_api_evidence_reviewers','SELECT') OR has_function_privilege('authenticated','public.enterprise_api_record_evidence_review(text,uuid,uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('anon','public.enterprise_api_issue_evidence_reviewer(uuid,text,timestamptz,text,text)','EXECUTE') THEN RAISE EXCEPTION 'Review RPC or table exposure'; END IF;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000099',true);
 BEGIN
  PERFORM public.enterprise_api_issue_evidence_reviewer(a,repeat('c',64),now()+interval '12 hours','Reviewer','Delegation DOC-1');
  RAISE EXCEPTION 'Non-admin issued reviewer';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.enterprise_api_admin_evidence_reviewers(a);
  RAISE EXCEPTION 'Non-admin listed reviewers';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 r:=public.enterprise_api_issue_evidence_reviewer(a,repeat('c',64),now()+interval '12 hours','Reviewer','Delegation DOC-1');
 IF r->>'mode' IS DISTINCT FROM 'evidence_review' OR r->>'reviewer_id' IS NULL THEN RAISE EXCEPTION 'Reviewer issuance failed'; END IF;
 IF jsonb_array_length(public.enterprise_api_admin_evidence_reviewers(a))<>1 OR public.enterprise_api_admin_evidence_reviewers(a)->0->>'reviewer_id' IS DISTINCT FROM r->>'reviewer_id' THEN RAISE EXCEPTION 'Reviewer listing failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE did uuid; cid uuid:='30000000-0000-4000-8000-000000000001'; req uuid:=gen_random_uuid(); r jsonb; s jsonb; inp jsonb;
BEGIN
 r:=public.enterprise_api_register_decision(repeat('a',64),gen_random_uuid(),'{"title":"Test","description":"No application user"}');
 IF r->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'Registration failed: %',r; END IF;
 did:=(r->>'decision_id')::uuid;
 INSERT INTO public.decision_claims(id,workspace_id,claim_code,statement,claim_type,evidence_refs,assumptions,verification_status,source_reference,evidence_classification) VALUES(cid,did,'C-1','A customer assertion','opinion','[]','[]','not_verified','DOC-1','unverified_claim');
 IF public.enterprise_api_read_evidence_reviews(repeat('b',64),did,cid) IS NOT NULL THEN RAISE EXCEPTION 'Foreign read'; END IF;
 s:=public.enterprise_api_read_evidence_reviews(repeat('c',64),did,cid);
 IF s->>'status' IS DISTINCT FROM 'ok' OR s->>'statement' IS DISTINCT FROM 'A customer assertion' OR s->>'claim_digest' !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Snapshot failed: %',s; END IF;
 inp:=jsonb_build_object('claim_digest',s->>'claim_digest','verdict','supported','source_reference','Independent document','rationale','Compared against an independent source');
 IF public.enterprise_api_record_evidence_review(repeat('a',64),req,did,cid,inp) IS NOT NULL OR public.enterprise_api_record_evidence_review(repeat('b',64),req,did,cid,inp) IS NOT NULL THEN RAISE EXCEPTION 'Ordinary or foreign key wrote review'; END IF;
 IF public.enterprise_api_record_evidence_review(repeat('c',64),req,did,cid,inp||'{"reviewer_id":"forged"}')->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Forged reviewer accepted'; END IF;
 IF public.enterprise_api_record_evidence_review(repeat('c',64),req,did,cid,inp||jsonb_build_object('claim_digest',repeat('0',64)))->>'status' IS DISTINCT FROM 'claim_changed' THEN RAISE EXCEPTION 'Stale hash accepted'; END IF;
 r:=public.enterprise_api_record_evidence_review(repeat('c',64),req,did,cid,inp);
 IF r->>'status' IS DISTINCT FROM 'recorded' OR r->>'authorization_status' IS DISTINCT FROM 'not_evaluated' THEN RAISE EXCEPTION 'Review not recorded: %',r; END IF;
 IF public.enterprise_api_record_evidence_review(repeat('c',64),req,did,cid,inp)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Replay accepted'; END IF;
 s:=public.enterprise_api_read_evidence_reviews(repeat('a',64),did,cid);
 IF jsonb_array_length(s->'reviews')<>1 OR s->'reviews'->0->>'matches_current_claim' IS DISTINCT FROM 'true' OR s->'reviews'->0->>'verdict' IS DISTINCT FROM 'supported' THEN RAISE EXCEPTION 'Review recovery failed: %',s; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.decision_claims WHERE id=cid AND verification_status='not_verified') OR NOT EXISTS(SELECT 1 FROM public.decision_lifecycles WHERE workspace_id=did AND status='draft') THEN RAISE EXCEPTION 'Review changed canonical authorization or verification'; END IF;
 IF (SELECT count(*) FROM public.decision_events WHERE workspace_id=did AND payload->>'action'='api_evidence_review_recorded')<>1 THEN RAISE EXCEPTION 'Audit missing or duplicate'; END IF;
END $$;
RESET ROLE;
UPDATE public.decision_claims SET statement='Changed claim' WHERE id='30000000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$
DECLARE cid uuid:='30000000-0000-4000-8000-000000000001'; did uuid; s jsonb; old_hash text;
BEGIN
 SELECT workspace_id INTO did FROM public.decision_claims WHERE id=cid;
 s:=public.enterprise_api_read_evidence_reviews(repeat('c',64),did,cid);
 old_hash:=s->'reviews'->0->>'claim_digest';
 IF s->'reviews'->0->>'matches_current_claim' IS DISTINCT FROM 'false' OR s->>'claim_digest'=old_hash THEN RAISE EXCEPTION 'Review incorrectly current after change'; END IF;
 IF public.enterprise_api_record_evidence_review(repeat('c',64),gen_random_uuid(),did,cid,jsonb_build_object('claim_digest',old_hash,'verdict','supported','source_reference','DOC','rationale','stale'))->>'status' IS DISTINCT FROM 'claim_changed' THEN RAISE EXCEPTION 'Stale review write accepted'; END IF;
 IF public.enterprise_api_read_evidence_reviews(repeat('c',64),did,cid)->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'Fifth metered request missing'; END IF;
 IF public.enterprise_api_read_evidence_reviews(repeat('c',64),did,cid)->>'status' IS DISTINCT FROM 'quota_exceeded' THEN RAISE EXCEPTION 'Quota exceeded not enforced'; END IF;
END $$;
RESET ROLE;
UPDATE public.enterprise_api_keys SET revoked_at=now() WHERE key_digest=repeat('c',64);
SET LOCAL ROLE service_role;
DO $$
DECLARE did uuid; cid uuid:='30000000-0000-4000-8000-000000000001';
BEGIN
 SELECT workspace_id INTO did FROM public.decision_claims WHERE id=cid;
 IF public.enterprise_api_read_evidence_reviews(repeat('c',64),did,cid) IS NOT NULL THEN RAISE EXCEPTION 'Revoked reviewer read'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
