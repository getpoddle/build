-- P0 Phase 7 review candidate. Apply ONLY to an isolated database after
-- 20261218122500_enterprise_api_decision_registration.sql. Not a production migration.
-- Evidence attestations are separate from canonical claim verification and never authorize execution.
CREATE TABLE public.enterprise_api_evidence_reviewers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 key_id uuid NOT NULL UNIQUE,
 reviewer_name text NOT NULL CHECK(length(btrim(reviewer_name)) BETWEEN 1 AND 100),
 authority_reference text NOT NULL CHECK(length(btrim(authority_reference)) BETWEEN 1 AND 500),
 provisioned_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT
);
ALTER TABLE public.enterprise_api_evidence_reviewers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_evidence_reviewers FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.enterprise_api_evidence_reviewers TO service_role;

CREATE TABLE public.enterprise_api_evidence_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reviewer_id uuid NOT NULL REFERENCES public.enterprise_api_evidence_reviewers(id) ON DELETE RESTRICT,
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 decision_id uuid NOT NULL,
 claim_id uuid NOT NULL,
 request_id uuid NOT NULL,
 claim_digest text NOT NULL CHECK(claim_digest ~ '^[0-9a-f]{64}$'),
 verdict text NOT NULL CHECK(verdict IN ('supported','contradicted','inconclusive')),
 source_reference text NOT NULL CHECK(length(btrim(source_reference)) BETWEEN 1 AND 500),
 rationale text NOT NULL CHECK(length(btrim(rationale)) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account_id,request_id)
);
CREATE INDEX enterprise_api_evidence_reviews_claim_idx ON public.enterprise_api_evidence_reviews(account_id,decision_id,claim_id,created_at DESC,id);
ALTER TABLE public.enterprise_api_evidence_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_evidence_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_evidence_reviews TO service_role;

-- Explicit, dedicated evidence-only credential; not a new app user or an agent.
-- Only the existing super-admin authority can issue a fresh key. No rotation
-- from an existing submission key; revoke the old key and issue a new one.
CREATE FUNCTION public.enterprise_api_issue_evidence_reviewer(p_account uuid,p_digest text,p_expires timestamptz,p_name text,p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor uuid:=auth.uid(); k uuid; rid uuid;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=actor) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 500
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_accounts WHERE id=p_account AND status='active' AND organization_id IS NOT NULL) THEN
  RAISE EXCEPTION 'Invalid reviewer';
 END IF;
 k:=public.enterprise_api_issue_key(p_account,p_digest,p_expires,ARRAY['evidence_verification'],NULL);
 INSERT INTO public.enterprise_api_evidence_reviewers(account_id,key_id,reviewer_name,authority_reference,provisioned_by)
 VALUES(p_account,k,btrim(p_name),btrim(p_reference),actor) RETURNING id INTO rid;
 RETURN jsonb_build_object('id',k,'reviewer_id',rid,'mode','evidence_review');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_issue_evidence_reviewer(uuid,text,timestamptz,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_issue_evidence_reviewer(uuid,text,timestamptz,text,text) TO authenticated;

-- The digest binds the database claim row as observed, including its evidence
-- refs and source fields. A changed row requires a new review. This does not
-- prove the truth of the referenced external source.
CREATE FUNCTION public.enterprise_api_evidence_claim_snapshot(p_account uuid,p_decision uuid,p_claim uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('decision_id',w.id,'claim_id',c.id,'statement',c.statement,
 'source_reference',c.source_reference,'claim_digest',encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex'))
 FROM public.enterprise_accounts a JOIN public.workspaces w ON w.organization_id=a.organization_id AND w.api_origin_account_id=a.id
 JOIN public.decision_claims c ON c.workspace_id=w.id
 WHERE a.id=p_account AND w.id=p_decision AND w.source='api' AND NOT coalesce(w.is_encrypted,true) AND c.id=p_claim AND current_user='service_role';
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_evidence_claim_snapshot(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_evidence_claim_snapshot(uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_read_evidence_reviews(p_digest text,p_decision uuid,p_claim uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; k uuid; snap jsonb; r jsonb; reviews jsonb;
BEGIN
 IF current_user<>'service_role' OR p_decision IS NULL OR p_claim IS NULL THEN RETURN NULL; END IF;
 SELECT account_id,key_id INTO a,k FROM public.enterprise_api_authorize(p_digest,'evidence_verification');
 IF NOT FOUND THEN RETURN NULL; END IF;
 snap:=public.enterprise_api_evidence_claim_snapshot(a,p_decision,p_claim);
 IF snap IS NULL THEN RETURN NULL; END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'evidence_verification',gen_random_uuid());
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM a OR (r->>'key_id')::uuid IS DISTINCT FROM k THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 SELECT coalesce(jsonb_agg(x.entry ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) INTO reviews FROM (
  SELECT id,created_at,jsonb_build_object('review_id',id,'reviewer_id',reviewer_id,'verdict',verdict,'source_reference',source_reference,'rationale',rationale,
   'claim_digest',claim_digest,'reviewed_at',created_at,'matches_current_claim',claim_digest=snap->>'claim_digest') entry
  FROM public.enterprise_api_evidence_reviews WHERE account_id=a AND decision_id=p_decision AND claim_id=p_claim ORDER BY created_at DESC,id DESC LIMIT 20
 ) x;
 RETURN snap||jsonb_build_object('status','ok','reviews',reviews,'review_limit',20,'authorization_status','not_evaluated','independence','separate_registered_credential_only');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_evidence_reviews(text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_evidence_reviews(text,uuid,uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_record_evidence_review(p_digest text,p_request uuid,p_decision uuid,p_claim uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE g public.enterprise_api_evidence_reviewers%ROWTYPE; snap jsonb; r jsonb; rid uuid:=gen_random_uuid();
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_decision IS NULL OR p_claim IS NULL THEN RETURN NULL; END IF;
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object'
 OR (p_input-'claim_digest'-'verdict'-'source_reference'-'rationale')<>'{}'::jsonb
 OR jsonb_typeof(p_input->'claim_digest') IS DISTINCT FROM 'string' OR p_input->>'claim_digest' !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(p_input->'verdict') IS DISTINCT FROM 'string' OR p_input->>'verdict' NOT IN ('supported','contradicted','inconclusive')
 OR jsonb_typeof(p_input->'source_reference') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'source_reference')) NOT BETWEEN 1 AND 500
 OR jsonb_typeof(p_input->'rationale') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'rationale')) NOT BETWEEN 1 AND 2000
 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT x.* INTO g FROM public.enterprise_api_evidence_reviewers x
 JOIN public.enterprise_api_authorize(p_digest,'evidence_verification') a ON a.key_id=x.key_id AND a.account_id=x.account_id
 WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes s WHERE s.key_id=x.key_id AND s.product_code<>'evidence_verification')
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_agent_grants ag WHERE ag.key_id=x.key_id);
 IF NOT FOUND THEN RETURN NULL; END IF;
 snap:=public.enterprise_api_evidence_claim_snapshot(g.account_id,p_decision,p_claim);
 IF snap IS NULL THEN RETURN NULL; END IF;
 -- Reject any historic submitter using the same key, even if its scopes changed.
 IF EXISTS(SELECT 1 FROM public.decision_events e WHERE e.workspace_id=p_decision
  AND e.payload->>'credential_id'=g.key_id::text AND e.payload->>'action'='api_evidence_registered' AND e.payload->>'claim_id'=p_claim::text)
 OR EXISTS(SELECT 1 FROM public.decision_events e WHERE e.workspace_id=p_decision AND e.event_type='decision_created' AND e.payload->>'credential_id'=g.key_id::text)
 THEN RETURN NULL; END IF;
 IF snap->>'claim_digest' IS DISTINCT FROM p_input->>'claim_digest' THEN RETURN jsonb_build_object('status','claim_changed'); END IF;
 -- Reserve quota within the same transaction as the review and audit entry.
 r:=public.enterprise_api_reserve_request(p_digest,'evidence_verification',p_request);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM g.account_id OR (r->>'key_id')::uuid IS DISTINCT FROM g.key_id THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 INSERT INTO public.enterprise_api_evidence_reviews(id,reviewer_id,account_id,decision_id,claim_id,request_id,claim_digest,verdict,source_reference,rationale)
 VALUES(rid,g.id,g.account_id,p_decision,p_claim,p_request,p_input->>'claim_digest',p_input->>'verdict',btrim(p_input->>'source_reference'),btrim(p_input->>'rationale'));
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(p_decision,'team_note','system','enterprise_api:reviewer:'||g.id::text,
 jsonb_build_object('action','api_evidence_review_recorded','account_id',g.account_id,'credential_id',g.key_id,'reviewer_id',g.id,'review_id',rid,'request_id',p_request,'claim_id',p_claim,'claim_digest',p_input->>'claim_digest','verdict',p_input->>'verdict','authorization_status','not_evaluated'));
 RETURN jsonb_build_object('status','recorded','review_id',rid,'reviewer_id',g.id,'request_id',p_request,'decision_id',p_decision,'claim_id',p_claim,
  'claim_digest',p_input->>'claim_digest','verdict',p_input->>'verdict','authorization_status','not_evaluated','independence','separate_registered_credential_only');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_evidence_review(text,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_record_evidence_review(text,uuid,uuid,uuid,jsonb) TO service_role;

-- Super-admin list for credential management; never exposes digests or secrets.
CREATE FUNCTION public.enterprise_api_admin_evidence_reviewers(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor uuid:=auth.uid(); r jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=actor) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('reviewer_id',id,'key_id',key_id,'reviewer_name',reviewer_name,'authority_reference',authority_reference) ORDER BY created_at DESC),'[]'::jsonb) INTO r FROM public.enterprise_api_evidence_reviewers WHERE account_id=p_account;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_evidence_reviewers(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_evidence_reviewers(uuid) TO authenticated;
