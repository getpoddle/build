-- Extends the existing Frankfurt baseline transaction. No Stripe calls or live price IDs.
-- Runs only against the synthetic, data-free reconstruction in GitHub CI.
DO $guard$ BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
 OR to_regprocedure('public.enterprise_api_register_decision(text,uuid,jsonb)') IS NULL
 OR (SELECT count(*) FROM public.enterprise_accounts) <> 2
 OR EXISTS(SELECT 1 FROM public.enterprise_accounts WHERE legal_company_name NOT LIKE 'Synthetic tenant %')
 THEN RAISE EXCEPTION 'Refusing billing rehearsal outside expected disposable baseline'; END IF;
END $guard$;

-- Install current checked-in release candidates exactly, in dependency order.
\ir ../docs/enterprise-developer-console.review.sql
\ir ../docs/enterprise-developer-billing.review.sql
\ir ../docs/enterprise-developer-standard-plans.review.sql
\ir ../docs/enterprise-api-commercial-cost-controls.review.sql

-- Model the existing Frankfurt service-role grants verified on 2026-12-22.
-- This does not restore client grants or real credentials; all changes roll back.
GRANT SELECT,INSERT,UPDATE ON public.organizations,public.organization_members,
 public.enterprise_accounts,public.enterprise_contracts,public.enterprise_licences,
 public.enterprise_api_entitlements,public.enterprise_api_keys,public.enterprise_api_key_scopes,
 public.enterprise_api_products,public.enterprise_api_usage TO service_role;
GRANT SELECT,INSERT ON public.enterprise_api_audit_logs,public.enterprise_api_requests TO service_role;

DO $check$ DECLARE t text; sig text; f regprocedure;
BEGIN
 FOREACH t IN ARRAY ARRAY['enterprise_developer_console_accounts','enterprise_developer_console_challenges',
 'enterprise_developer_console_sessions','enterprise_developer_console_keys','enterprise_api_checkout_plans',
 'enterprise_api_checkout_plan_products','enterprise_api_checkout_attempts','enterprise_api_checkout_events',
 'enterprise_api_governance_pool_usage'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||t) AND relrowsecurity)
   OR has_table_privilege('anon','public.'||t,'SELECT,INSERT,UPDATE,DELETE')
   OR has_table_privilege('authenticated','public.'||t,'SELECT,INSERT,UPDATE,DELETE')
  THEN RAISE EXCEPTION 'Billing table privilege/row security: %',t; END IF;
 END LOOP;
 FOREACH sig IN ARRAY ARRAY['enterprise_console_begin(text,text,text)','enterprise_console_verify(text,text)',
 'enterprise_console_issue_key(text,text,text[])','enterprise_api_configure_standard_plans(text,text,text)',
 'enterprise_api_checkout_prepare(text,uuid)','enterprise_api_checkout_claim(uuid,text,text,text)',
 'enterprise_api_checkout_apply(uuid,bigint,text,text,text,text,text,bigint,boolean,boolean,timestamptz,timestamptz)',
 'enterprise_api_checkout_usage(text)','enterprise_api_reserve_request(text,text,uuid)'] LOOP
  f:=to_regprocedure('public.'||sig);
  IF f IS NULL OR NOT has_function_privilege('service_role',f,'EXECUTE')
    OR has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE')
  THEN RAISE EXCEPTION 'Billing RPC privilege: %',sig; END IF;
 END LOOP;
END $check$;

-- Seed only synthetic API capabilities, never the live product catalogue.
INSERT INTO public.enterprise_api_products(code,display_name,enabled,runtime_ready)
SELECT code,code,true,true FROM unnest(ARRAY['decision_ledger','decision_trail','decision_map','decision_replay',
 'decision_ownership','delegation_of_authority','decision_assurance','decision_exposure','evidence_identification',
 'evidence_verification','outcome_intelligence','pattern_intelligence','governance_report','quick_analysis','war_room']) AS code
ON CONFLICT(code) DO NOTHING;

SET LOCAL ROLE service_role;
DO $billing$
DECLARE plan uuid; attempt uuid; account uuid; org uuid; licence uuid; g bigint; r jsonb;
 start_at timestamptz:=now()-interval '1 hour'; end_at timestamptz:=now()+interval '29 days';
 challenge text:=repeat('3',64); session text:=repeat('a',64); other_session text:=repeat('b',64);
 digest text:=repeat('f',64); req uuid:=gen_random_uuid(); month_start date:=date_trunc('month',now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF NOT public.enterprise_console_begin('billing@example.invalid','Synthetic billing customer',challenge) THEN RAISE EXCEPTION 'Developer challenge failed'; END IF;
 IF public.enterprise_console_verify(challenge,session)->>'status' IS DISTINCT FROM 'verified' THEN RAISE EXCEPTION 'Developer verification failed'; END IF;
 IF NOT public.enterprise_console_begin('billing-other@example.invalid','Synthetic other customer',repeat('4',64)) THEN RAISE EXCEPTION 'Second challenge failed'; END IF;
 IF public.enterprise_console_verify(repeat('4',64),other_session)->>'status' IS DISTINCT FROM 'verified' THEN RAISE EXCEPTION 'Second developer verification failed'; END IF;
 SELECT id INTO STRICT account FROM public.enterprise_accounts WHERE primary_contact_email='billing@example.invalid';
 IF public.enterprise_console_issue_key(session,digest,ARRAY['decision_ledger']) IS NOT NULL THEN
  RAISE EXCEPTION 'Unpaid customer issued key'; END IF;
 PERFORM public.enterprise_api_configure_standard_plans('price_CIDeveloper','price_CIBusiness','price_CIEnterprise');
 IF (SELECT count(*) FROM public.enterprise_api_checkout_plans)<>3
 OR EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plans WHERE enabled)
 OR public.enterprise_api_checkout_catalogue(session) IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'Unverified plan exposed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plans WHERE commercial_code='developer' AND amount_minor=9900 AND governance_limit=1000 AND currency='USD' AND billing_interval='month')
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plans WHERE commercial_code='business' AND amount_minor=49900 AND governance_limit=10000)
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_checkout_plans WHERE commercial_code='enterprise' AND amount_minor=150000 AND governance_limit=50000)
 THEN RAISE EXCEPTION 'Standard plan mismatch'; END IF;
 UPDATE public.enterprise_api_checkout_plans SET enabled=true;
 SELECT id INTO STRICT plan FROM public.enterprise_api_checkout_plans WHERE commercial_code='developer';
 IF jsonb_array_length(public.enterprise_api_checkout_catalogue(session))<>3 THEN RAISE EXCEPTION 'Catalogue unavailable'; END IF;
 IF public.enterprise_api_checkout_prepare(repeat('c',64),plan) IS NOT NULL THEN RAISE EXCEPTION 'Anonymous checkout allowed'; END IF;
 r:=public.enterprise_api_checkout_prepare(session,plan);
 attempt:=(r->>'attempt_id')::uuid;
 IF attempt IS NULL OR r->>'price' IS DISTINCT FROM 'price_CIDeveloper'
 OR public.enterprise_api_checkout_prepare(session,plan)->>'attempt_id' IS DISTINCT FROM attempt::text
 THEN RAISE EXCEPTION 'Checkout preparation/idempotency failed'; END IF;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI1');
 IF g IS NULL OR g<1 THEN RAISE EXCEPTION 'Unpaid event was not claimed'; END IF;
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_CI1','sub_CI','cus_CI','price_CIDeveloper','usd',0,false,false,start_at,end_at) IS DISTINCT FROM 'inactive' THEN RAISE EXCEPTION 'Unpaid event status mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_licences WHERE account_id=account) THEN RAISE EXCEPTION 'Unpaid licence created'; END IF;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI2');
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_CI2','sub_CI','cus_CI','price_CIDeveloper','usd',9900,true,false,start_at,end_at) IS DISTINCT FROM 'active'
 THEN RAISE EXCEPTION 'Paid provisioning failed'; END IF;
 SELECT organization_id INTO STRICT org FROM public.enterprise_accounts WHERE id=account;
 SELECT id INTO STRICT licence FROM public.enterprise_licences WHERE account_id=account;
 IF NOT EXISTS(SELECT 1 FROM public.organizations WHERE id=org AND api_only AND owner_id IS NULL)
 OR EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=org)
 OR EXISTS(SELECT 1 FROM public.enterprise_api_entitlements WHERE account_id=account AND product_code='governance_report')
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_entitlements WHERE account_id=account AND product_code='quick_analysis' AND monthly_limit=25)
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_entitlements WHERE account_id=account AND product_code='war_room' AND monthly_limit=5)
 THEN RAISE EXCEPTION 'Incorrect paid organisation/entitlements'; END IF;
 IF public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI2') IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Duplicate Stripe event admitted'; END IF;
 IF public.enterprise_console_issue_key(session,digest,ARRAY['decision_ledger','decision_map','quick_analysis']) IS NULL
 THEN RAISE EXCEPTION 'Paid API key unavailable'; END IF;
 IF public.enterprise_api_reserve_request(digest,'decision_ledger',req)->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Paid admission failed'; END IF;
 IF public.enterprise_api_reserve_request(digest,'decision_ledger',req)->>'status' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'Duplicate handling failed'; END IF;
 r:=public.enterprise_api_checkout_usage(session);
 IF r->>'governance_used' IS DISTINCT FROM '1' OR public.enterprise_api_checkout_usage(other_session) IS NOT NULL
 THEN RAISE EXCEPTION 'Usage accounting or session isolation failed'; END IF;
 -- Set only this synthetic tenant near its limit to avoid 999 rate-limited calls.
 UPDATE public.enterprise_api_governance_pool_usage SET consumed=999 WHERE account_id=account AND period_start=month_start;
 IF public.enterprise_api_reserve_request(digest,'decision_map',gen_random_uuid())->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Final shared unit failed'; END IF;
 IF public.enterprise_api_reserve_request(digest,'decision_ledger',gen_random_uuid())->>'status' IS DISTINCT FROM 'quota_exceeded' THEN RAISE EXCEPTION 'Shared quota exceeded'; END IF;
 IF public.enterprise_api_reserve_request(digest,'quick_analysis',gen_random_uuid())->>'status' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Independent AI allowance failed'; END IF;
 r:=public.enterprise_api_checkout_usage(session);
 IF r->>'governance_used' IS DISTINCT FROM '1000' OR r->>'quick_used' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Usage mismatch at limit'; END IF;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI3');
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_CI3','sub_CI','cus_CI','price_CIDeveloper','usd',0,false,false,start_at,end_at) IS DISTINCT FROM 'inactive' THEN RAISE EXCEPTION 'Failed payment event status mismatch'; END IF;
 IF public.enterprise_api_reserve_request(digest,'quick_analysis',gen_random_uuid())->>'status' IS DISTINCT FROM 'unauthorized' THEN RAISE EXCEPTION 'Failed payment did not suspend licensed access'; END IF;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI4');
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_CI4','sub_CI','cus_CI','price_CIDeveloper','usd',9900,true,false,start_at,end_at) IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'Renewal event status mismatch'; END IF;
 IF (SELECT count(*) FROM public.enterprise_licences WHERE account_id=account)<>1 THEN RAISE EXCEPTION 'Renewal created duplicate licence'; END IF;
 UPDATE public.enterprise_licences SET status='suspended',suspended_at=clock_timestamp() WHERE id=licence;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI5');
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_CI5','sub_CI','cus_CI','price_CIDeveloper','usd',9900,true,false,start_at,end_at) IS DISTINCT FROM 'manual_review'
 THEN RAISE EXCEPTION 'Manual hold bypassed'; END IF;
 g:=public.enterprise_api_checkout_claim(attempt,'sub_CI','cus_CI','evt_CI6');
 IF public.enterprise_api_checkout_apply(attempt,g,'evt_CI6','sub_CI','cus_CI','price_CIDeveloper','usd',0,false,true,start_at,end_at) IS DISTINCT FROM 'inactive' THEN RAISE EXCEPTION 'Cancellation event status mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_contracts WHERE account_id=account AND status='active') THEN RAISE EXCEPTION 'Cancellation did not expire contract'; END IF;
END $billing$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
-- The enclosing unified baseline test rolls back all schema, data and grants.
