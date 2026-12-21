-- Phase 10d candidate: after updated Phase 10c (historical verifier capture).
-- Signed receipts record assertions, not independent proof of external truth.
-- All states are append-only and never authorize execution or modify lifecycle.
CREATE TABLE public.enterprise_api_execution_outcomes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 permit_id uuid NOT NULL REFERENCES public.enterprise_api_execution_permits(id) ON DELETE RESTRICT,
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 actor_key_id uuid NOT NULL,
 reporter_kind text NOT NULL CHECK(reporter_kind IN ('executor','signed_source')),
 request_id uuid NOT NULL,
 observation jsonb NOT NULL,
 signature_hex text CHECK(signature_hex ~ '^[0-9a-f]{128}$'),
 outcome text NOT NULL CHECK(outcome IN ('succeeded','failed','unknown')),
 result_digest text NOT NULL CHECK(result_digest ~ '^[0-9a-f]{64}$'),
 observed_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(actor_key_id,account_id) REFERENCES public.enterprise_api_keys(id,account_id) ON DELETE RESTRICT,
 CHECK((reporter_kind='signed_source')=(signature_hex IS NOT NULL)),
 UNIQUE(account_id,reporter_kind,request_id),
 UNIQUE(permit_id,reporter_kind,observed_at),
 UNIQUE(permit_id,reporter_kind,outcome,result_digest)
);
ALTER TABLE public.enterprise_api_execution_outcomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_execution_outcomes FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON TABLE public.enterprise_api_execution_outcomes TO service_role;

-- Historical source identity is captured immutably in the permit, rather than
-- trusting a mutable runtime profile after consumption. Different terminal
-- assertions are disputed forever, even if a later statement agrees again.
CREATE FUNCTION public.enterprise_api_execution_outcome_summary(p_permit uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE n integer; e integer; s integer; terminal_count integer; terminal_executor integer; terminal_source integer; latest timestamptz; decision text; result text; state text;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 SELECT count(*),count(*) FILTER(WHERE reporter_kind='executor'),count(*) FILTER(WHERE reporter_kind='signed_source'),
  count(DISTINCT (o.outcome,o.result_digest)) FILTER(WHERE outcome<>'unknown'),
  count(*) FILTER(WHERE reporter_kind='executor' AND outcome<>'unknown'),
  count(*) FILTER(WHERE reporter_kind='signed_source' AND outcome<>'unknown'),max(recorded_at)
 INTO n,e,s,terminal_count,terminal_executor,terminal_source,latest
 FROM public.enterprise_api_execution_outcomes o WHERE permit_id=p_permit;
 IF terminal_count>1 THEN state:='disputed';
 ELSIF terminal_count=0 THEN state:=CASE WHEN n=0 THEN 'not_observed' ELSE 'unknown' END;
 ELSIF terminal_executor>0 AND terminal_source>0 THEN state:='matched_signed_reports';
 ELSIF terminal_source>0 THEN state:='signed_source_only';
 ELSE state:='executor_reported_unverified'; END IF;
 IF terminal_count=1 THEN SELECT outcome,result_digest INTO decision,result FROM public.enterprise_api_execution_outcomes WHERE permit_id=p_permit AND outcome<>'unknown' LIMIT 1; END IF;
 RETURN jsonb_build_object('reconciliation_status',state,'reported_outcome',decision,'result_digest',result,'executor_report_count',e,'signed_source_count',s,'last_reported_at',latest,'verification_level','registered_assertions_only','execution_allowed',false);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_execution_outcome_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_execution_outcome_summary(uuid) TO service_role;

CREATE FUNCTION public.enterprise_api_record_execution_outcome(p_digest text,p_request uuid,p_kind text,p_input jsonb,p_verified_verifier uuid,p_verified_key text,p_signature text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE p public.enterprise_api_execution_permits%ROWTYPE; r public.enterprise_api_action_requests%ROWTYPE;
 t public.enterprise_api_execution_permit_terminals%ROWTYPE; ident jsonb; k uuid; product text; q jsonb; obs timestamptz; receipt uuid; failure text;
BEGIN
 IF current_user<>'service_role' OR p_request IS NULL THEN RETURN NULL; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('executor','signed_source') OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
 OR (p_input-'permit_id'-'authorization_id'-'binding_digest'-'action_digest'-'outcome'-'result_digest'-'observed_at'-'source_reference')<>'{}'::jsonb
 OR NOT (p_input ?& ARRAY['permit_id','authorization_id','binding_digest','action_digest','outcome','result_digest','observed_at','source_reference'])
 OR EXISTS(SELECT 1 FROM jsonb_each(p_input) z WHERE jsonb_typeof(z.value)<>'string')
 OR p_input->>'permit_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR p_input->>'authorization_id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR p_input->>'binding_digest' !~ '^[0-9a-f]{64}$' OR p_input->>'action_digest' !~ '^[0-9a-f]{64}$' OR p_input->>'result_digest' !~ '^[0-9a-f]{64}$'
 OR p_input->>'outcome' NOT IN ('succeeded','failed','unknown') OR length(btrim(p_input->>'source_reference')) NOT BETWEEN 1 AND 500
 OR p_input->>'observed_at' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$'
 OR (p_kind='executor' AND (p_verified_verifier IS NOT NULL OR p_verified_key IS NOT NULL OR p_signature IS NOT NULL))
 OR (p_kind='signed_source' AND (p_verified_verifier IS NULL OR p_verified_key IS NULL OR p_signature IS NULL OR p_signature !~ '^[0-9a-f]{128}$'))
 THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END IF;
 BEGIN obs:=(p_input->>'observed_at')::timestamptz; EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('status','invalid_input','execution_allowed',false); END;
 SELECT * INTO p FROM public.enterprise_api_execution_permits WHERE id=(p_input->>'permit_id')::uuid;
 IF NOT FOUND THEN RETURN NULL; END IF;
 product:=CASE WHEN p_kind='executor' THEN 'delegation_of_authority' ELSE 'evidence_verification' END;
 SELECT z.key_id INTO k FROM public.enterprise_api_authorize(p_digest,product) z WHERE z.account_id=p.account_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_kind='executor' THEN
  IF k<>p.executor_key_id THEN RETURN NULL; END IF;
 ELSE
  ident:=public.enterprise_api_action_verifier_identity(p_digest);
  IF ident IS NULL OR ident->>'verifier_id' IS DISTINCT FROM p.verifier_id::text OR p_verified_verifier IS DISTINCT FROM p.verifier_id
  OR ident->>'public_key_hex' IS DISTINCT FROM p.verifier_public_key_hex OR p_verified_key IS DISTINCT FROM p.verifier_public_key_hex THEN RETURN NULL; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p.authorization_id::text,913760));
 SELECT * INTO t FROM public.enterprise_api_execution_permit_terminals WHERE permit_id=p.id AND status='consumed';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_consumed','execution_allowed',false); END IF;
 SELECT * INTO r FROM public.enterprise_api_action_requests WHERE id=p.authorization_id;
 -- Millisecond precision statements may immediately follow consumption;
 -- truncate the exact DB timestamp to the signed millisecond precision.
 IF obs<date_trunc('milliseconds',t.recorded_at) OR obs>clock_timestamp()+interval '30 seconds'
 OR p_input->>'authorization_id' IS DISTINCT FROM p.authorization_id::text OR p_input->>'binding_digest' IS DISTINCT FROM p.binding_digest
 OR p_input->>'action_digest' IS DISTINCT FROM r.proposed_action->>'action_digest' THEN RETURN jsonb_build_object('status','binding_mismatch','execution_allowed',false); END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_execution_outcomes o WHERE o.account_id=p.account_id AND o.reporter_kind=p_kind AND o.request_id=p_request)
 OR EXISTS(SELECT 1 FROM public.enterprise_api_execution_outcomes o WHERE o.permit_id=p.id AND o.reporter_kind=p_kind AND (o.observed_at=obs OR (o.outcome=p_input->>'outcome' AND o.result_digest=p_input->>'result_digest'))) THEN RETURN jsonb_build_object('status','duplicate','execution_allowed',false); END IF;
 IF (SELECT count(*) FROM public.enterprise_api_execution_outcomes WHERE permit_id=p.id AND reporter_kind=p_kind)>=20 THEN RETURN jsonb_build_object('status','capacity_unavailable','execution_allowed',false); END IF;
 BEGIN
  q:=public.enterprise_api_reserve_request(p_digest,product,p_request);
  IF q->>'status' IS DISTINCT FROM 'accepted' THEN failure:=coalesce(q->>'status','unavailable');RAISE SQLSTATE 'PD014';END IF;
  IF q->>'account_id' IS DISTINCT FROM p.account_id::text OR q->>'key_id' IS DISTINCT FROM k::text THEN failure:='unavailable';RAISE SQLSTATE 'PD014';END IF;
  INSERT INTO public.enterprise_api_execution_outcomes(permit_id,account_id,actor_key_id,reporter_kind,request_id,observation,signature_hex,outcome,result_digest,observed_at)
  VALUES(p.id,p.account_id,k,p_kind,p_request,p_input,p_signature,p_input->>'outcome',p_input->>'result_digest',obs) RETURNING id INTO receipt;
  INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload) VALUES(r.decision_id,'outcome_logged','system','enterprise_api:execution_outcome',
   jsonb_build_object('action','api_execution_outcome_observation','account_id',p.account_id,'credential_id',k,'permit_id',p.id,'authorization_id',p.authorization_id,'receipt_id',receipt,'request_id',p_request,'reporter_kind',p_kind,'outcome',p_input->>'outcome','result_digest',p_input->>'result_digest','verification_level','registered_assertions_only','execution_allowed',false));
  RETURN jsonb_build_object('status','recorded','receipt_id',receipt,'permit_id',p.id,'decision_id',r.decision_id,'request_id',p_request,'execution_allowed',false)||public.enterprise_api_execution_outcome_summary(p.id);
 EXCEPTION WHEN SQLSTATE 'PD014' THEN RETURN jsonb_build_object('status',failure,'execution_allowed',false);
 END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_record_execution_outcome(text,uuid,text,jsonb,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_record_execution_outcome(text,uuid,text,jsonb,uuid,text,text) TO service_role;

-- Private projection. Called only after an authorized and metered Outcome
-- Intelligence read, or by the public read wrapper below. Rechecks entitlement.
CREATE FUNCTION public.enterprise_api_execution_outcome_projection(p_digest text,p_decision uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE a uuid; result jsonb;
BEGIN
 IF current_user<>'service_role' OR p_decision IS NULL OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 25 THEN RETURN NULL; END IF;
 SELECT z.account_id INTO a FROM public.enterprise_api_authorize(p_digest,'outcome_intelligence') z JOIN public.enterprise_accounts ac ON ac.id=z.account_id
 JOIN public.workspaces w ON w.id=p_decision AND w.organization_id=ac.organization_id AND w.api_origin_account_id=ac.id AND w.source='api' AND NOT coalesce(w.is_encrypted,true);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(x.row ORDER BY x.recorded_at DESC,x.pid),'[]'::jsonb) INTO result FROM (
  SELECT p.id pid,t.recorded_at,jsonb_build_object('permit_id',p.id,'authorization_id',p.authorization_id,'binding_digest',p.binding_digest,
   'action_digest',r.proposed_action->>'action_digest','consumed_at',t.recorded_at,'permit_expires_at',p.expires_at)||public.enterprise_api_execution_outcome_summary(p.id) AS row
  FROM public.enterprise_api_execution_permits p JOIN public.enterprise_api_execution_permit_terminals t ON t.permit_id=p.id AND t.status='consumed'
  JOIN public.enterprise_api_action_requests r ON r.id=p.authorization_id WHERE p.account_id=a AND r.decision_id=p_decision
  ORDER BY t.recorded_at DESC,p.id OFFSET p_offset LIMIT p_limit
 ) x;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_execution_outcome_projection(text,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_execution_outcome_projection(text,uuid,integer,integer) TO service_role;

CREATE FUNCTION public.enterprise_api_read_execution_outcomes(p_digest text,p_decision uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE r jsonb; records jsonb;
BEGIN
 IF current_user<>'service_role' THEN RETURN NULL; END IF;
 records:=public.enterprise_api_execution_outcome_projection(p_digest,p_decision,p_offset,p_limit);
 IF records IS NULL THEN RETURN NULL; END IF;
 BEGIN
  -- Use the existing Outcome Intelligence metering and current scope checks.
  r:=public.enterprise_api_read_governance(p_digest,p_decision,'outcome_intelligence',p_offset,p_limit);
  IF r->>'status' IS DISTINCT FROM 'ok' THEN RETURN r; END IF;
  records:=public.enterprise_api_execution_outcome_projection(p_digest,p_decision,p_offset,p_limit);
  IF records IS NULL THEN RAISE SQLSTATE 'PD015'; END IF;
  RETURN jsonb_build_object('status','ok','decision_id',p_decision,'offset',p_offset,'limit',p_limit,'data',jsonb_build_object('execution_outcomes',records),'execution_allowed',false,'authorization_status','not_evaluated');
 EXCEPTION WHEN SQLSTATE 'PD015' THEN RETURN NULL;END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_execution_outcomes(text,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_execution_outcomes(text,uuid,integer,integer) TO service_role;
