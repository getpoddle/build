-- Review candidate: install only after developer console and Frankfurt validation.
-- No fake auth user, organization membership or app licence is granted.
ALTER TABLE public.organizations ADD COLUMN api_only boolean NOT NULL DEFAULT false;
ALTER TABLE public.organizations ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.organizations ADD CONSTRAINT organizations_principal_check CHECK ((api_only AND owner_id IS NULL) OR (NOT api_only AND owner_id IS NOT NULL));
CREATE POLICY organizations_api_only_private ON public.organizations AS RESTRICTIVE FOR ALL TO anon,authenticated USING (NOT api_only) WITH CHECK (NOT api_only);
CREATE FUNCTION public.enterprise_api_guard_org_type() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.api_only IS DISTINCT FROM OLD.api_only THEN RAISE EXCEPTION 'Organization principal is immutable'; END IF;
 IF TG_OP='INSERT' AND NEW.api_only AND current_user NOT IN ('service_role','postgres') THEN RAISE EXCEPTION 'API principal requires server provisioning'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER enterprise_api_guard_org_type BEFORE INSERT OR UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_guard_org_type();
CREATE FUNCTION public.enterprise_api_guard_org_membership() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.organizations WHERE id=NEW.organization_id AND api_only) THEN RAISE EXCEPTION 'API-only organizations cannot have app members'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_guard_org_type(),public.enterprise_api_guard_org_membership() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER enterprise_api_guard_org_membership BEFORE INSERT OR UPDATE ON public.organization_members FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_guard_org_membership();

-- Empty, server-managed catalogue: never invent Stripe price IDs or customer allowances.
CREATE TABLE public.enterprise_api_checkout_plans(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 commercial_code text UNIQUE CHECK(commercial_code IN ('developer','business','enterprise')),
 governance_limit bigint CHECK(governance_limit BETWEEN 1 AND 100000000),
 CHECK((commercial_code IS NULL)=(governance_limit IS NULL)),
 stripe_price text NOT NULL UNIQUE CHECK(stripe_price ~ '^price_[A-Za-z0-9]+$'),
 currency text NOT NULL CHECK(currency IN ('USD','EUR','GBP')),amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 1000000000),
 billing_interval text NOT NULL CHECK(billing_interval IN ('month','year')),
 max_workspaces integer NOT NULL CHECK(max_workspaces BETWEEN 1 AND 100000),
 ai_session_limit integer NOT NULL CHECK(ai_session_limit BETWEEN 1 AND 1000000),enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE public.enterprise_api_checkout_plan_products(
 plan_id uuid NOT NULL REFERENCES public.enterprise_api_checkout_plans(id) ON DELETE CASCADE,
 product_code text NOT NULL REFERENCES public.enterprise_api_products(code),
 monthly_limit bigint NOT NULL CHECK(monthly_limit BETWEEN 1 AND 100000000),
 requests_per_minute integer NOT NULL CHECK(requests_per_minute BETWEEN 1 AND 10000),
 PRIMARY KEY(plan_id,product_code),
 CHECK(product_code IN ('decision_ledger','decision_trail','decision_map','decision_replay','decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification','evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','war_room','quick_analysis'))
);
CREATE TABLE public.enterprise_api_checkout_attempts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 plan_id uuid NOT NULL REFERENCES public.enterprise_api_checkout_plans(id) ON DELETE RESTRICT,
 plan_snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '23 hours',
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','bound','expired','ended')),
 stripe_subscription text UNIQUE, stripe_customer text,
 contract_id uuid REFERENCES public.enterprise_contracts(id), licence_id uuid REFERENCES public.enterprise_licences(id),
 sync_generation bigint NOT NULL DEFAULT 0, applied_generation bigint NOT NULL DEFAULT 0,
 billing_suspended_at timestamptz,
 CHECK((contract_id IS NULL)=(licence_id IS NULL))
);
CREATE UNIQUE INDEX enterprise_api_checkout_one_attempt ON public.enterprise_api_checkout_attempts(account_id) WHERE state IN ('pending','bound','ended');
CREATE TABLE public.enterprise_api_checkout_events(event_id text PRIMARY KEY, attempt_id uuid NOT NULL REFERENCES public.enterprise_api_checkout_attempts(id), processed_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.enterprise_api_checkout_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_api_checkout_plan_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_api_checkout_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_api_checkout_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_checkout_plans,public.enterprise_api_checkout_plan_products,public.enterprise_api_checkout_attempts,public.enterprise_api_checkout_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.enterprise_api_checkout_plans,public.enterprise_api_checkout_plan_products,public.enterprise_api_checkout_attempts,public.enterprise_api_checkout_events TO service_role;

CREATE FUNCTION public.enterprise_api_checkout_catalogue(p_session text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.enterprise_developer_console_sessions s WHERE s.digest=p_session AND s.expires_at>now())
 THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'amount_minor',p.amount_minor,'currency',p.currency,'interval',p.billing_interval,'commercial_code',p.commercial_code,'governance_limit',p.governance_limit,'quick_limit',(SELECT monthly_limit FROM public.enterprise_api_checkout_plan_products WHERE plan_id=p.id AND product_code='quick_analysis'),'war_limit',(SELECT monthly_limit FROM public.enterprise_api_checkout_plan_products WHERE plan_id=p.id AND product_code='war_room')) ORDER BY p.amount_minor)
 FROM public.enterprise_api_checkout_plans p WHERE p.enabled
 AND EXISTS(SELECT 1 FROM public.enterprise_developer_console_sessions s JOIN public.enterprise_developer_console_accounts d ON d.email=s.email JOIN public.enterprise_accounts a ON a.id=d.account_id WHERE s.digest=p_session AND s.expires_at>now() AND a.status='onboarding' AND a.organization_id IS NULL)
 AND EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plan_products pp WHERE pp.plan_id=p.id AND pp.product_code='decision_ledger')
 AND NOT EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plan_products pp JOIN public.enterprise_api_products pr ON pr.code=pp.product_code WHERE pp.plan_id=p.id AND (NOT pr.enabled OR NOT pr.runtime_ready))), '[]'::jsonb) ELSE NULL END
$$;

CREATE FUNCTION public.enterprise_api_checkout_prepare(p_session text,p_plan uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE customer uuid; owner_email text; a public.enterprise_accounts%ROWTYPE; attempt public.enterprise_api_checkout_attempts%ROWTYPE; plan public.enterprise_api_checkout_plans%ROWTYPE; products jsonb; snap jsonb;
BEGIN
 SELECT d.account_id,d.email INTO customer,owner_email FROM public.enterprise_developer_console_sessions s JOIN public.enterprise_developer_console_accounts d ON d.email=s.email WHERE s.digest=p_session AND s.expires_at>now() FOR UPDATE OF s;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO a FROM public.enterprise_accounts WHERE id=customer FOR UPDATE;
 IF a.status<>'onboarding' OR a.organization_id IS NOT NULL OR a.stripe_customer_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.enterprise_contracts WHERE account_id=customer) OR EXISTS(SELECT 1 FROM public.enterprise_licences WHERE account_id=customer) THEN RETURN NULL; END IF;
 SELECT * INTO attempt FROM public.enterprise_api_checkout_attempts WHERE account_id=customer AND state IN ('pending','bound','ended') FOR UPDATE;
 IF FOUND THEN
  IF attempt.state<>'pending' OR attempt.plan_id<>p_plan OR attempt.expires_at<=now() OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plans WHERE id=p_plan AND enabled) THEN RETURN NULL; END IF;
 ELSE
  SELECT * INTO plan FROM public.enterprise_api_checkout_plans WHERE id=p_plan AND enabled FOR SHARE;
  IF NOT FOUND THEN RETURN NULL;END IF;
  SELECT jsonb_agg(jsonb_build_object('code',pp.product_code,'monthly_limit',pp.monthly_limit,'rpm',pp.requests_per_minute) ORDER BY pp.product_code) INTO products
  FROM public.enterprise_api_checkout_plan_products pp JOIN public.enterprise_api_products pr ON pr.code=pp.product_code WHERE pp.plan_id=p_plan AND pr.enabled AND pr.runtime_ready;
  IF products IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) x WHERE x->>'code'='decision_ledger') OR jsonb_array_length(products)<>(SELECT count(*) FROM public.enterprise_api_checkout_plan_products WHERE plan_id=p_plan) THEN RETURN NULL; END IF;
  snap:=jsonb_build_object('price',plan.stripe_price,'amount_minor',plan.amount_minor,'currency',plan.currency,'interval',plan.billing_interval,'max_workspaces',plan.max_workspaces,'ai_session_limit',plan.ai_session_limit,'products',products,'commercial_code',plan.commercial_code,'governance_limit',plan.governance_limit);
  INSERT INTO public.enterprise_api_checkout_attempts(account_id,plan_id,plan_snapshot) VALUES(customer,p_plan,snap) RETURNING * INTO attempt;
 END IF;
 RETURN attempt.plan_snapshot||jsonb_build_object('attempt_id',attempt.id,'email',owner_email,'expires_at',attempt.expires_at);
END $$;

-- Only trusted Stripe webhook adapter may call the following RPCs. The generation
-- is assigned before refreshing Stripe, so slower earlier observations cannot win.
CREATE FUNCTION public.enterprise_api_checkout_claim(p_attempt uuid,p_subscription text,p_customer text,p_event text) RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE result bigint;
BEGIN
 IF p_subscription !~ '^sub_[A-Za-z0-9]+$' OR p_customer !~ '^cus_[A-Za-z0-9]+$' OR p_event !~ '^evt_[A-Za-z0-9]+$' OR p_subscription IS NULL OR p_customer IS NULL OR p_event IS NULL THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_checkout_events WHERE event_id=p_event) THEN RETURN 0; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_checkout_attempts WHERE id=p_attempt AND state='ended' AND stripe_subscription=p_subscription AND stripe_customer=p_customer) THEN RETURN 0; END IF;
 UPDATE public.enterprise_api_checkout_attempts SET sync_generation=sync_generation+1,stripe_subscription=p_subscription,stripe_customer=p_customer,state='bound'
 WHERE id=p_attempt AND state IN ('pending','bound') AND (stripe_subscription IS NULL OR stripe_subscription=p_subscription) AND (stripe_customer IS NULL OR stripe_customer=p_customer)
 RETURNING sync_generation INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.enterprise_api_checkout_expire(p_attempt uuid) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 WITH changed AS (UPDATE public.enterprise_api_checkout_attempts SET state='expired' WHERE id=p_attempt AND state='pending' AND stripe_subscription IS NULL RETURNING 1) SELECT EXISTS(SELECT 1 FROM changed)
$$;

CREATE FUNCTION public.enterprise_api_checkout_apply(p_attempt uuid,p_generation bigint,p_event text,p_subscription text,p_customer text,p_price text,p_currency text,p_paid_amount bigint,p_paid boolean,p_terminal boolean,p_start timestamptz,p_end timestamptz) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE t public.enterprise_api_checkout_attempts%ROWTYPE; a public.enterprise_accounts%ROWTYPE; org uuid; c uuid; l uuid; z jsonb; good boolean; mark timestamptz; prev_status text; prev_suspend timestamptz; contract_status text; start_day date; end_day date;
BEGIN
 SELECT * INTO t FROM public.enterprise_api_checkout_attempts WHERE id=p_attempt FOR UPDATE;
 IF NOT FOUND OR t.stripe_subscription IS DISTINCT FROM p_subscription OR t.stripe_customer IS DISTINCT FROM p_customer OR p_generation IS NULL OR p_generation>t.sync_generation OR t.state<>'bound' THEN RETURN 'rejected'; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_api_checkout_events WHERE event_id=p_event) THEN RETURN 'duplicate'; END IF;
 IF p_generation<t.sync_generation OR p_generation<=t.applied_generation THEN RETURN 'stale'; END IF;
 SELECT * INTO a FROM public.enterprise_accounts WHERE id=t.account_id FOR UPDATE;
 good:=coalesce(p_paid AND NOT p_terminal AND p_price=t.plan_snapshot->>'price' AND upper(p_currency)=t.plan_snapshot->>'currency'
 AND p_paid_amount>=(t.plan_snapshot->>'amount_minor')::bigint AND p_start<=now() AND p_end>now() AND p_end>p_start
 AND p_end<=p_start+CASE WHEN t.plan_snapshot->>'interval'='month' THEN interval '32 days' ELSE interval '367 days' END,false);
 IF good THEN
  start_day:=(p_start AT TIME ZONE 'UTC')::date;end_day:=((p_end-interval '1 microsecond') AT TIME ZONE 'UTC')::date;
  IF t.contract_id IS NULL THEN
   IF a.status<>'onboarding' OR a.organization_id IS NOT NULL OR a.stripe_customer_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.enterprise_contracts WHERE account_id=a.id) OR EXISTS(SELECT 1 FROM public.enterprise_licences WHERE account_id=a.id) THEN RETURN 'manual_review'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(t.plan_snapshot->'products') p LEFT JOIN public.enterprise_api_products pr ON pr.code=p->>'code' WHERE pr.code IS NULL OR NOT pr.enabled OR NOT pr.runtime_ready) THEN RETURN 'manual_review'; END IF;
   INSERT INTO public.organizations(name,slug,owner_id,api_only) VALUES(a.legal_company_name,'api-'||a.id::text,NULL,true) RETURNING id INTO org;
   INSERT INTO public.enterprise_contracts(account_id,contract_value,currency,start_date,end_date,billing_frequency,payment_terms_days,status,notes)
   VALUES(a.id,(t.plan_snapshot->>'amount_minor')::numeric/100,t.plan_snapshot->>'currency',start_day,end_day,CASE WHEN t.plan_snapshot->>'interval'='month' THEN 'monthly' ELSE 'annual' END,0,'active','Stripe API subscription') RETURNING id INTO c;
   INSERT INTO public.enterprise_licences(account_id,contract_id,organization_id,status,licence_type,authorized_users,max_workspaces,max_departments,ai_session_limit,governance_capabilities,access_start,access_end,activated_at,notes)
   VALUES(a.id,c,org,'active','full',1,(t.plan_snapshot->>'max_workspaces')::integer,1,(t.plan_snapshot->>'ai_session_limit')::integer,'{"enabled_capabilities":[]}'::jsonb,start_day,end_day,now(),'API only; no application membership') RETURNING id INTO l;
   FOR z IN SELECT * FROM jsonb_array_elements(t.plan_snapshot->'products') LOOP
    INSERT INTO public.enterprise_api_entitlements(account_id,contract_id,product_code,enabled,monthly_limit,valid_from,valid_until,requests_per_minute)
    VALUES(a.id,c,z->>'code',true,(z->>'monthly_limit')::bigint,p_start,p_end,(z->>'rpm')::integer);
   END LOOP;
   UPDATE public.enterprise_accounts SET organization_id=org,stripe_customer_id=p_customer,status='active' WHERE id=a.id;
   UPDATE public.enterprise_api_checkout_attempts SET contract_id=c,licence_id=l WHERE id=t.id;
  ELSE
   -- Respect administrator holds (account paused, contract terminated/expired,
   -- or licence suspended by someone other than this billing process).
   SELECT status INTO contract_status FROM public.enterprise_contracts WHERE id=t.contract_id AND account_id=a.id FOR UPDATE;
   SELECT status,suspended_at INTO prev_status,prev_suspend FROM public.enterprise_licences WHERE id=t.licence_id AND account_id=a.id AND organization_id=a.organization_id AND contract_id=t.contract_id FOR UPDATE;
   IF a.status='active' AND contract_status='active' AND (prev_status='active' OR (prev_status='suspended' AND t.billing_suspended_at IS NOT NULL AND prev_suspend=t.billing_suspended_at)) THEN
    UPDATE public.enterprise_contracts SET start_date=start_day,end_date=end_day WHERE id=t.contract_id;
    UPDATE public.enterprise_licences SET access_start=start_day,access_end=end_day,status='active',suspended_at=NULL WHERE id=t.licence_id;
    UPDATE public.enterprise_api_entitlements SET valid_from=p_start,valid_until=p_end WHERE account_id=a.id AND contract_id=t.contract_id;
    UPDATE public.enterprise_api_checkout_attempts SET billing_suspended_at=NULL WHERE id=t.id;
   ELSE RETURN 'manual_review'; END IF;
  END IF;
 ELSE
  IF t.licence_id IS NOT NULL THEN
   mark:=clock_timestamp();
   UPDATE public.enterprise_licences SET status='suspended',suspended_at=mark WHERE id=t.licence_id AND account_id=a.id AND status='active';
   IF FOUND THEN UPDATE public.enterprise_api_checkout_attempts SET billing_suspended_at=mark WHERE id=t.id; END IF;
   IF p_terminal THEN UPDATE public.enterprise_contracts SET status='expired' WHERE id=t.contract_id AND account_id=a.id AND status='active'; END IF;
  END IF;
  IF p_terminal THEN UPDATE public.enterprise_api_checkout_attempts SET state='ended' WHERE id=t.id; END IF;
 END IF;
 INSERT INTO public.enterprise_api_checkout_events(event_id,attempt_id) VALUES(p_event,t.id);
 UPDATE public.enterprise_api_checkout_attempts SET applied_generation=p_generation WHERE id=t.id;
 INSERT INTO public.enterprise_api_audit_logs(account_id,actor_id,action) VALUES(a.id,NULL,CASE WHEN good THEN 'stripe_api_subscription_paid' ELSE 'stripe_api_subscription_inactive' END);
 RETURN CASE WHEN good THEN 'active' ELSE 'inactive' END;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_checkout_catalogue(text),public.enterprise_api_checkout_prepare(text,uuid),public.enterprise_api_checkout_claim(uuid,text,text,text),public.enterprise_api_checkout_expire(uuid),public.enterprise_api_checkout_apply(uuid,bigint,text,text,text,text,text,bigint,boolean,boolean,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_checkout_catalogue(text),public.enterprise_api_checkout_prepare(text,uuid),public.enterprise_api_checkout_claim(uuid,text,text,text),public.enterprise_api_checkout_expire(uuid),public.enterprise_api_checkout_apply(uuid,bigint,text,text,text,text,text,bigint,boolean,boolean,timestamptz,timestamptz) TO service_role;

CREATE FUNCTION public.enterprise_api_checkout_customer(p_session text) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT t.stripe_customer FROM public.enterprise_developer_console_sessions s
 JOIN public.enterprise_developer_console_accounts d ON d.email=s.email
 JOIN public.enterprise_api_checkout_attempts t ON t.account_id=d.account_id AND t.state='bound'
 JOIN public.enterprise_accounts a ON a.id=t.account_id AND a.stripe_customer_id=t.stripe_customer
 WHERE s.digest=p_session AND s.expires_at>now() AND t.contract_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_checkout_customer(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_checkout_customer(text) TO service_role;
