-- Isolated API-only identities; no auth.users, app role, membership or licence changes.
CREATE TABLE public.enterprise_developer_console_accounts (
 email text PRIMARY KEY CHECK (email = lower(trim(email)) AND length(email) BETWEEN 3 AND 254),
 account_id uuid NOT NULL UNIQUE REFERENCES public.enterprise_accounts(id) ON DELETE CASCADE,
 verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.enterprise_developer_console_challenges (
 digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
 email text NOT NULL,
 company text,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
 consumed_at timestamptz
);
CREATE INDEX ON public.enterprise_developer_console_challenges(email,created_at);
CREATE INDEX ON public.enterprise_developer_console_challenges(created_at);
CREATE TABLE public.enterprise_developer_console_sessions (
 digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
 email text NOT NULL REFERENCES public.enterprise_developer_console_accounts(email) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX ON public.enterprise_developer_console_sessions(email);
ALTER TABLE public.enterprise_developer_console_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_developer_console_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_developer_console_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_developer_console_accounts,public.enterprise_developer_console_challenges,public.enterprise_developer_console_sessions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.enterprise_developer_console_accounts,public.enterprise_developer_console_challenges,public.enterprise_developer_console_sessions TO service_role;

CREATE FUNCTION public.enterprise_console_begin(p_email text,p_company text,p_digest text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 IF p_email IS NULL OR p_email <> lower(trim(p_email)) OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR (p_company IS NOT NULL AND (length(trim(p_company)) NOT BETWEEN 1 AND 200)) OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 -- Serialize only challenge issuance to enforce global and per-email budgets across workers.
 PERFORM pg_advisory_xact_lock(781432011);
 DELETE FROM public.enterprise_developer_console_challenges WHERE created_at < now()-interval '1 day';
 DELETE FROM public.enterprise_developer_console_sessions WHERE expires_at <= now();
 IF (SELECT count(*) FROM public.enterprise_developer_console_challenges WHERE email=p_email AND created_at>now()-interval '1 hour')>=3
 OR (SELECT count(*) FROM public.enterprise_developer_console_challenges WHERE created_at>now()-interval '1 day')>=200 THEN RETURN false; END IF;
 INSERT INTO public.enterprise_developer_console_challenges(digest,email,company) VALUES(p_digest,p_email,trim(p_company));
 RETURN true;
END $$;

CREATE FUNCTION public.enterprise_console_verify(p_digest text,p_session text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE challenge public.enterprise_developer_console_challenges%ROWTYPE; customer uuid;
BEGIN
 IF p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$' OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_digest=p_session THEN RETURN NULL; END IF;
 UPDATE public.enterprise_developer_console_challenges SET consumed_at=now()
 WHERE digest=p_digest AND consumed_at IS NULL AND expires_at>now() RETURNING * INTO challenge;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('enterprise-console:'||challenge.email,0));
 SELECT account_id INTO customer FROM public.enterprise_developer_console_accounts WHERE email=challenge.email;
 IF NOT FOUND THEN
  IF challenge.company IS NULL THEN RETURN jsonb_build_object('status','registration_required'); END IF;
  -- A verified mailbox is not proof of authority over an existing contracted account.
  IF EXISTS(SELECT 1 FROM public.enterprise_accounts WHERE lower(trim(primary_contact_email))=challenge.email OR lower(trim(technical_contact_email))=challenge.email) THEN
   RETURN jsonb_build_object('status','existing_company_contact');
  END IF;
  INSERT INTO public.enterprise_accounts(legal_company_name,primary_contact_email,status)
  VALUES(challenge.company,challenge.email,'onboarding') RETURNING id INTO customer;
  INSERT INTO public.enterprise_developer_console_accounts(email,account_id) VALUES(challenge.email,customer);
 END IF;
 -- Only the latest verified session remains active; never persist the raw token.
 DELETE FROM public.enterprise_developer_console_sessions WHERE email=challenge.email;
 INSERT INTO public.enterprise_developer_console_sessions(digest,email) VALUES(p_session,challenge.email);
 RETURN jsonb_build_object('status','verified');
END $$;

CREATE FUNCTION public.enterprise_console_snapshot(p_session text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT jsonb_build_object('company',a.legal_company_name,'email',d.email,'account_status',a.status,
 'products',coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.display_name,'code',p.code,'monthly_limit',e.monthly_limit,'consumed',coalesce(u.consumed,0)) ORDER BY p.display_name)
 FROM public.enterprise_api_entitlements e JOIN public.enterprise_api_products p ON p.code=e.product_code
 JOIN public.enterprise_contracts c ON c.id=e.contract_id AND c.account_id=e.account_id
 LEFT JOIN public.enterprise_api_usage u ON u.account_id=e.account_id AND u.product_code=e.product_code AND u.period_start=date_trunc('month',now() AT TIME ZONE 'UTC')::date
 WHERE e.account_id=a.id AND a.status='active' AND e.enabled AND p.enabled AND p.runtime_ready AND e.valid_from<=now() AND e.valid_until>now()
 AND c.status='active' AND current_date BETWEEN c.start_date AND c.end_date
 AND EXISTS(SELECT 1 FROM public.enterprise_licences l WHERE l.account_id=a.id AND l.organization_id=a.organization_id AND l.contract_id=c.id AND l.status='active' AND current_date BETWEEN l.access_start AND l.access_end)), '[]'::jsonb))
 FROM public.enterprise_developer_console_sessions s JOIN public.enterprise_developer_console_accounts d ON d.email=s.email
 JOIN public.enterprise_accounts a ON a.id=d.account_id WHERE s.digest=p_session AND s.expires_at>now()
$$;

CREATE FUNCTION public.enterprise_console_signout(p_session text) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
 WITH removed AS (DELETE FROM public.enterprise_developer_console_sessions WHERE digest=p_session RETURNING 1) SELECT EXISTS(SELECT 1 FROM removed)
$$;
REVOKE ALL ON FUNCTION public.enterprise_console_begin(text,text,text),public.enterprise_console_verify(text,text),public.enterprise_console_snapshot(text),public.enterprise_console_signout(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_console_begin(text,text,text),public.enterprise_console_verify(text,text),public.enterprise_console_snapshot(text),public.enterprise_console_signout(text) TO service_role;

-- Only standard keys for newly self-registered accounts, explicitly selected by the owner.
-- Existing admin, agent, reviewer and verifier keys are never managed by this console.
CREATE TABLE public.enterprise_developer_console_keys (
 key_id uuid PRIMARY KEY REFERENCES public.enterprise_api_keys(id) ON DELETE CASCADE,
 email text NOT NULL REFERENCES public.enterprise_developer_console_accounts(email) ON DELETE CASCADE
);
ALTER TABLE public.enterprise_developer_console_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_developer_console_keys FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.enterprise_developer_console_keys TO service_role;

CREATE FUNCTION public.enterprise_console_issue_key(p_session text,p_digest text,p_products text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE customer uuid; owner_email text; expiry timestamptz; new_key uuid; scope_code text; scope_expiry timestamptz;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_products IS NULL OR cardinality(p_products) NOT BETWEEN 1 AND 15 OR array_position(p_products,NULL) IS NOT NULL
 OR EXISTS(SELECT 1 FROM unnest(p_products) x WHERE x NOT IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis')) THEN RETURN NULL; END IF;
 SELECT d.account_id,d.email INTO customer,owner_email FROM public.enterprise_developer_console_sessions s JOIN public.enterprise_developer_console_accounts d ON d.email=s.email WHERE s.digest=p_session AND s.expires_at>now() FOR UPDATE OF s;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.enterprise_accounts WHERE id=customer AND status='active' AND organization_id IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF (SELECT count(*) FROM public.enterprise_api_keys k JOIN public.enterprise_developer_console_keys ck ON ck.key_id=k.id WHERE ck.email=owner_email AND k.account_id=customer AND k.revoked_at IS NULL AND k.expires_at>now())>=3 THEN RETURN NULL; END IF;
 expiry:=now()+interval '30 days';
 FOREACH scope_code IN ARRAY p_products LOOP
  SELECT max(least(e.valid_until,((c.end_date+1)::timestamp AT TIME ZONE 'UTC'),((l.access_end+1)::timestamp AT TIME ZONE 'UTC'))) INTO scope_expiry
  FROM public.enterprise_api_entitlements e JOIN public.enterprise_api_products p ON p.code=e.product_code
  JOIN public.enterprise_contracts c ON c.account_id=e.account_id AND c.id=e.contract_id
  JOIN public.enterprise_accounts a ON a.id=e.account_id
  JOIN public.enterprise_licences l ON l.account_id=e.account_id AND l.organization_id=a.organization_id AND l.contract_id=c.id
  WHERE e.account_id=customer AND e.product_code=scope_code AND e.enabled AND p.enabled AND p.runtime_ready
  AND e.valid_from<=now() AND e.valid_until>now() AND c.status='active' AND l.status='active'
  AND (now() AT TIME ZONE 'UTC')::date BETWEEN c.start_date AND c.end_date
  AND (now() AT TIME ZONE 'UTC')::date BETWEEN l.access_start AND l.access_end;
  IF scope_expiry IS NULL OR scope_expiry<=now() THEN RETURN NULL; END IF;
  expiry:=least(expiry,scope_expiry);
 END LOOP;
 INSERT INTO public.enterprise_api_keys(account_id,key_digest,expires_at) VALUES(customer,p_digest,expiry) RETURNING id INTO new_key;
 INSERT INTO public.enterprise_api_key_scopes(key_id,account_id,product_code) SELECT new_key,customer,code FROM (SELECT DISTINCT unnest(p_products) code) x;
 INSERT INTO public.enterprise_developer_console_keys(key_id,email) VALUES(new_key,owner_email);
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(customer,NULL,'developer_console_key_issued:'||new_key::text);
 RETURN jsonb_build_object('id',new_key,'expires_at',expiry);
END $$;

CREATE FUNCTION public.enterprise_console_keys(p_session text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',k.id,'expires_at',k.expires_at,'revoked_at',k.revoked_at) ORDER BY k.created_at DESC),'[]'::jsonb)
 FROM public.enterprise_developer_console_sessions s JOIN public.enterprise_developer_console_accounts d ON d.email=s.email
 JOIN public.enterprise_developer_console_keys ck ON ck.email=d.email JOIN public.enterprise_api_keys k ON k.id=ck.key_id AND k.account_id=d.account_id
 WHERE s.digest=p_session AND s.expires_at>now()
$$;

CREATE FUNCTION public.enterprise_console_revoke_key(p_session text,p_key uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE customer uuid; owner_email text;
BEGIN
 SELECT d.account_id,d.email INTO customer,owner_email FROM public.enterprise_developer_console_sessions s JOIN public.enterprise_developer_console_accounts d ON d.email=s.email WHERE s.digest=p_session AND s.expires_at>now() FOR UPDATE OF s;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.enterprise_api_keys k SET revoked_at=now() FROM public.enterprise_developer_console_keys ck
 WHERE k.id=p_key AND ck.key_id=k.id AND ck.email=owner_email AND k.account_id=customer AND k.revoked_at IS NULL;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(customer,NULL,'developer_console_key_revoked:'||p_key::text);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_console_issue_key(text,text,text[]),public.enterprise_console_keys(text),public.enterprise_console_revoke_key(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_console_issue_key(text,text,text[]),public.enterprise_console_keys(text),public.enterprise_console_revoke_key(text,uuid) TO service_role;
