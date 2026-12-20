-- P0 Phase 10b review candidate. Isolated only, after Phase 10a and Phase 9.
-- Source signatures are verified by the trusted Edge Function, not by SQL.
-- A registered source's signed assertion is NOT proof that the external system
-- is trustworthy or that the action occurred. Never grants execution.
CREATE TABLE public.enterprise_api_action_verifiers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 key_id uuid NOT NULL UNIQUE,
 source_name text NOT NULL CHECK(length(btrim(source_name)) BETWEEN 1 AND 100),
 authority_reference text NOT NULL CHECK(length(btrim(authority_reference)) BETWEEN 1 AND 500),
 public_key_hex text NOT NULL UNIQUE CHECK(public_key_hex ~ '^[0-9a-f]{64}$' AND public_key_hex<>repeat('0',64)),
 provisioned_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT
);
ALTER TABLE public.enterprise_api_action_verifiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_action_verifiers FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.enterprise_api_action_verifiers TO service_role;
CREATE TRIGGER enterprise_api_input_revision_row AFTER INSERT OR UPDATE OR DELETE ON public.enterprise_api_action_verifiers
 FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_advance_input_revision('account','account_id');
CREATE TRIGGER enterprise_api_input_revision_truncate AFTER TRUNCATE ON public.enterprise_api_action_verifiers
 FOR EACH STATEMENT EXECUTE FUNCTION public.enterprise_api_advance_input_revision();

CREATE TABLE public.enterprise_api_action_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 authorization_id uuid NOT NULL REFERENCES public.enterprise_api_action_policy_bindings(authorization_id) ON DELETE RESTRICT,
 verifier_id uuid NOT NULL REFERENCES public.enterprise_api_action_verifiers(id) ON DELETE RESTRICT,
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 binding_digest text NOT NULL CHECK(binding_digest ~ '^[0-9a-f]{64}$'),
 observed_at timestamptz NOT NULL,
 observation jsonb NOT NULL,
 signature_hex text NOT NULL CHECK(signature_hex ~ '^[0-9a-f]{128}$'),
 public_key_hex text NOT NULL CHECK(public_key_hex ~ '^[0-9a-f]{64}$'),
 verdict text NOT NULL CHECK(verdict IN ('matched','mismatch')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(authorization_id,verifier_id), UNIQUE(account_id,request_id)
);
ALTER TABLE public.enterprise_api_action_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_action_observations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_action_observations TO service_role;
-- Receipts deliberately are not a revision source: recording them must not
-- invalidate the exact policy binding they refer to.

CREATE FUNCTION public.enterprise_api_issue_action_verifier(p_account uuid,p_digest text,p_expires timestamptz,p_name text,p_reference text,p_public_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor uuid:=auth.uid(); k uuid; v uuid;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=actor) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 500
 OR p_public_key IS NULL OR p_public_key !~ '^[0-9a-f]{64}$' OR p_public_key=repeat('0',64)
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_accounts WHERE id=p_account AND status='active' AND organization_id IS NOT NULL) THEN RAISE EXCEPTION 'Invalid source registration'; END IF;
 k:=public.enterprise_api_issue_key(p_account,p_digest,p_expires,ARRAY['evidence_verification'],NULL);
 INSERT INTO public.enterprise_api_action_verifiers(account_id,key_id,source_name,authority_reference,public_key_hex,provisioned_by)
 VALUES(p_account,k,btrim(p_name),btrim(p_reference),p_public_key,actor) RETURNING id INTO v;
 RETURN jsonb_build_object('id',k,'verifier_id',v,'mode','signed_action_observation');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_issue_action_verifier(uuid,text,timestamptz,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_issue_action_verifier(uuid,text,timestamptz,text,text,text) TO authenticated;

CREATE FUNCTION public.enterprise_api_admin_action_verifiers(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admins WHERE id=auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.verifier_id),'[]'::jsonb) FROM
 (SELECT id verifier_id,key_id,source_name,authority_reference,created_at FROM public.enterprise_api_action_verifiers WHERE account_id=p_account ORDER BY created_at DESC,id LIMIT 500) x);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_admin_action_verifiers(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_admin_action_verifiers(uuid) TO authenticated;

-- Resolve only a dedicated currently authorized verifier (not an ordinary
-- evidence reviewer or action-submitting agent), with the exact signing key.
CREATE FUNCTION public.enterprise_api_action_verifier_identity(p_digest text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_build_object('verifier_id',v.id,'public_key_hex',v.public_key_hex)
 FROM public.enterprise_api_action_verifiers v
 JOIN public.enterprise_api_authorize(p_digest,'evidence_verification') a ON a.key_id=v.key_id AND a.account_id=v.account_id
 WHERE current_user='service_role'
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes s WHERE s.key_id=v.key_id AND s.product_code<>'evidence_verification')
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_agent_grants g WHERE g.key_id=v.key_id)
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_evidence_reviewers g WHERE g.key_id=v.key_id);
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_action_verifier_identity(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_action_verifier_identity(text) TO service_role;

-- Read-only current agent scope check, independently of the verifier credential.
CREATE FUNCTION public.enterprise_api_observation_binding_current(p_authorization uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.enterprise_api_action_policy_bindings b
  JOIN public.enterprise_api_action_requests r ON r.id=b.authorization_id
  JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id
  JOIN public.enterprise_api_keys k ON k.id=g.key_id AND k.account_id=g.account_id
  WHERE current_user='service_role' AND b.authorization_id=p_authorization
  AND encode(sha256(convert_to(public.enterprise_api_action_policy_inputs(b.authorization_id)::text,'UTF8')),'hex')=b.input_digest
  AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['decision_ledger','decision_assurance','delegation_of_authority','evidence_verification']) s(product)
    WHERE NOT EXISTS(SELECT 1 FROM public.enterprise_api_authorize(k.key_digest,s.product) z WHERE z.account_id=g.account_id AND z.key_id=g.key_id))
 );
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_observation_binding_current(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_observation_binding_current(uuid) TO service_role;

-- Trusted Edge only: it verified Ed25519 over the exact canonical observation
-- against p_verified_key. Re-resolve identity and compare the key after the
-- lock and after reserving usage. SQL validates every structured field itself.
CREATE FUNCTION public.enterprise_api_record_action_observation(p_digest text,p_request uuid,p_verified_verifier uuid,p_verified_key text,p_input jsonb,p_signature text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE ident jsonb; v public.enterprise_api_action_verifiers%ROWTYPE; b public.enterprise_api_action_policy_bindings%ROWTYPE;
 ar public.enterprise_api_action_requests%ROWTYPE; aid uuid; obs jsonb; observed timestamptz; receipt uuid:=gen_random_uuid(); verdict text; reservation jsonb; failure text;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL OR p_verified_verifier IS NULL THEN RETURN NULL; END IF;
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object'
 OR (p_input-'authorization_id'-'binding_digest'-'observed_at'-'source_reference'-'observed_action')<>'{}'::jsonb
 OR jsonb_typeof(p_input->'authorization_id') IS DISTINCT FROM 'string' OR p_input->>'authorization_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR jsonb_typeof(p_input->'binding_digest') IS DISTINCT FROM 'string' OR p_input->>'binding_digest' !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(p_input->'observed_at') IS DISTINCT FROM 'string' OR p_input->>'observed_at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$'
 OR jsonb_typeof(p_input->'source_reference') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'source_reference')) NOT BETWEEN 1 AND 500
 OR btrim(p_input->>'source_reference')<>p_input->>'source_reference'
 OR p_signature IS NULL OR p_signature !~ '^[0-9a-f]{128}$' THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END IF;
 obs:=p_input->'observed_action';
 IF jsonb_typeof(obs) IS DISTINCT FROM 'object' OR (obs-'action_code'-'amount_minor'-'currency'-'external_reference'-'action_digest')<>'{}'::jsonb
 OR jsonb_typeof(obs->'action_code') IS DISTINCT FROM 'string' OR obs->>'action_code' !~ '^[a-z][a-z0-9_.-]{2,79}$'
 OR jsonb_typeof(obs->'currency') IS DISTINCT FROM 'string' OR obs->>'currency' !~ '^[A-Z]{3}$'
 OR jsonb_typeof(obs->'external_reference') IS DISTINCT FROM 'string' OR length(btrim(obs->>'external_reference')) NOT BETWEEN 1 AND 500 OR btrim(obs->>'external_reference')<>obs->>'external_reference'
 OR jsonb_typeof(obs->'action_digest') IS DISTINCT FROM 'string' OR obs->>'action_digest' !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(obs->'amount_minor') IS DISTINCT FROM 'number' THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END IF;
 IF (obs->>'amount_minor')::numeric<0 OR (obs->>'amount_minor')::numeric>1000000000000 OR trunc((obs->>'amount_minor')::numeric)<>(obs->>'amount_minor')::numeric THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END IF;
 BEGIN observed:=(p_input->>'observed_at')::timestamptz; EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END;
 aid:=(p_input->>'authorization_id')::uuid;
 ident:=public.enterprise_api_action_verifier_identity(p_digest);
 IF ident IS NULL OR ident->>'verifier_id' IS DISTINCT FROM p_verified_verifier::text OR ident->>'public_key_hex' IS DISTINCT FROM p_verified_key THEN RETURN NULL; END IF;
 SELECT * INTO v FROM public.enterprise_api_action_verifiers WHERE id=p_verified_verifier;
 -- Reject cross-tenant probes before inspecting the requested snapshot.
 SELECT r.* INTO ar FROM public.enterprise_api_action_requests r JOIN public.enterprise_api_agent_grants g ON g.id=r.agent_id
 JOIN public.enterprise_accounts a ON a.id=g.account_id JOIN public.workspaces w ON w.id=r.decision_id AND w.organization_id=a.organization_id AND w.api_origin_account_id=a.id AND w.source='api' AND NOT coalesce(w.is_encrypted,true)
 WHERE r.id=aid AND g.account_id=v.account_id AND g.key_id<>v.key_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(aid::text,913760));
 SELECT * INTO b FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=aid;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF b.input_digest IS DISTINCT FROM p_input->>'binding_digest' OR NOT public.enterprise_api_observation_binding_current(aid) THEN RETURN jsonb_build_object('status','stale','execution_allowed',false); END IF;
 IF observed<b.created_at-interval '1 second' OR observed<clock_timestamp()-interval '5 minutes' OR observed>clock_timestamp()+interval '30 seconds' THEN RETURN jsonb_build_object('status','observation_expired','execution_allowed',false); END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_action_observations WHERE authorization_id=aid AND verifier_id=v.id) THEN RETURN jsonb_build_object('status','duplicate','execution_allowed',false); END IF;
 BEGIN
  reservation:=public.enterprise_api_reserve_request(p_digest,'evidence_verification',p_request);
  IF reservation->>'status' IS DISTINCT FROM 'accepted' THEN failure:=coalesce(reservation->>'status','unavailable'); RAISE SQLSTATE 'PD011'; END IF;
  IF reservation->>'account_id' IS DISTINCT FROM v.account_id::text OR reservation->>'key_id' IS DISTINCT FROM v.key_id::text
   OR ident IS DISTINCT FROM public.enterprise_api_action_verifier_identity(p_digest) OR NOT public.enterprise_api_observation_binding_current(aid) THEN failure:='stale'; RAISE SQLSTATE 'PD011'; END IF;
  verdict:=CASE WHEN obs=ar.proposed_action THEN 'matched' ELSE 'mismatch' END;
  INSERT INTO public.enterprise_api_action_observations(id,authorization_id,verifier_id,account_id,request_id,binding_digest,observed_at,observation,signature_hex,public_key_hex,verdict)
  VALUES(receipt,aid,v.id,v.account_id,p_request,b.input_digest,observed,p_input,p_signature,p_verified_key,verdict);
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
  VALUES(ar.decision_id,'team_note','system','enterprise_api:action_verifier:'||v.id::text,jsonb_build_object('action','api_signed_action_observation','authorization_id',aid,'observation_id',receipt,'request_id',p_request,'account_id',v.account_id,'credential_id',v.key_id,'binding_digest',b.input_digest,'verdict',verdict,'execution_allowed',false));
  RETURN jsonb_build_object('status','recorded','observation_id',receipt,'authorization_id',aid,'verdict',verdict,'execution_allowed',false,'approval_status','not_granted');
 EXCEPTION WHEN SQLSTATE 'PD011' THEN RETURN jsonb_build_object('status',failure,'execution_allowed',false);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_action_observation(text,uuid,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_record_action_observation(text,uuid,uuid,text,jsonb,text) TO service_role;

-- Source mismatch is historical and cannot be overridden by another source's
-- match. Matched receipts count only for current bindings and fresh evidence.
-- Keep raw source details, source identity, public key and signature private.
CREATE FUNCTION public.enterprise_api_action_observation_summary(p_authorization uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b public.enterprise_api_action_policy_bindings%ROWTYPE; current_binding boolean; total int; mismatches int; matched int;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.enterprise_api_action_policy_bindings WHERE authorization_id=p_authorization;
 IF NOT FOUND THEN RETURN NULL; END IF;
 current_binding:=public.enterprise_api_observation_binding_current(p_authorization);
 SELECT count(*),count(*) FILTER(WHERE o.verdict='mismatch'),count(*) FILTER(WHERE current_binding AND o.verdict='matched'
 AND o.observed_at BETWEEN now()-interval '5 minutes' AND now()+interval '30 seconds'
 AND o.public_key_hex=v.public_key_hex AND EXISTS(SELECT 1 FROM public.enterprise_api_keys k WHERE k.id=v.key_id AND public.enterprise_api_action_verifier_identity(k.key_digest)->>'verifier_id'=v.id::text))
 INTO total,mismatches,matched FROM public.enterprise_api_action_observations o JOIN public.enterprise_api_action_verifiers v ON v.id=o.verifier_id
 WHERE o.authorization_id=p_authorization AND o.binding_digest=b.input_digest;
 RETURN jsonb_build_object('status',CASE WHEN mismatches>0 THEN 'source_mismatch' WHEN NOT current_binding THEN 'stale' WHEN matched>0 THEN 'source_match_recorded' WHEN total>0 THEN 'observation_expired' ELSE 'pending_source_observation' END,
 'matches_current_inputs',current_binding,'recorded_observation_count',total,'current_match_count',matched,'mismatch_count',mismatches,'execution_allowed',false,'approval_status','not_granted','proof_level','registered_source_signature');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_action_observation_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_action_observation_summary(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_read_bound_action_with_observation(p_digest text,p_request uuid,p_include_human_review boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b jsonb; s jsonb;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 IF p_include_human_review THEN b:=public.enterprise_api_read_bound_action_with_human_review(p_digest,p_request);
 ELSE b:=public.enterprise_api_read_bound_action(p_digest,p_request); END IF;
 IF b IS NULL THEN RETURN NULL; END IF;
 s:=public.enterprise_api_action_observation_summary((b->>'authorization_id')::uuid);
 IF s IS NULL THEN RETURN NULL; END IF;
 RETURN b||jsonb_build_object('action_verification',s);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_bound_action_with_observation(text,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_bound_action_with_observation(text,uuid,boolean) TO service_role;
-- Enrich only the already role-checked human inbox. A mismatch prevents further
-- positive recommendations, but existing human receipts remain historical.
CREATE FUNCTION public.enterprise_api_list_bound_human_reviews_with_observation(p_actor uuid,p_organization uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE b jsonb; item jsonb; s jsonb; items jsonb:='[]';
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 b:=public.enterprise_api_list_bound_human_reviews(p_actor,p_organization);
 IF b IS NULL THEN RETURN NULL; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(b->'reviews') LOOP
  s:=public.enterprise_api_action_observation_summary((item->>'authorization_id')::uuid);
  IF s IS NULL THEN RETURN NULL; END IF;
  item:=item||jsonb_build_object('action_verification',s,'can_approve',coalesce((item->>'can_approve')::boolean,false) AND s->>'status'<>'source_mismatch');
  items:=items||item;
 END LOOP;
 RETURN b||jsonb_build_object('reviews',items);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_list_bound_human_reviews_with_observation(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_list_bound_human_reviews_with_observation(uuid,uuid) TO service_role;
CREATE FUNCTION public.enterprise_api_record_bound_human_review_with_observation(p_actor uuid,p_authorization uuid,p_binding_digest text,p_verdict text,p_rationale text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
BEGIN
 IF current_user<>'service_role' OR p_actor IS NULL OR p_authorization IS NULL THEN RETURN NULL; END IF;
 -- Do not reveal observation existence to an ineligible actor.
 IF p_verdict='approve' THEN
  IF public.enterprise_api_bound_review_membership(p_authorization,p_actor,true) IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_authorization::text,913760));
  IF public.enterprise_api_action_observation_summary(p_authorization)->>'status'='source_mismatch' THEN RETURN jsonb_build_object('status','blocked','execution_allowed',false); END IF;
 END IF;
 RETURN public.enterprise_api_record_bound_human_review(p_actor,p_authorization,p_binding_digest,p_verdict,p_rationale);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_bound_human_review_with_observation(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_record_bound_human_review_with_observation(uuid,uuid,text,text,text) TO service_role;
