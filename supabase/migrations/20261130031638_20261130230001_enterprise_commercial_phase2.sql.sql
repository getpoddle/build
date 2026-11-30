/*
# Enterprise Commercial Management — Phase 2 (Accounts, Contracts, Licences)

1. Plain-English summary
   Adds the commercial layer that platform administrators use to run enterprise
   licensing: customer accounts, negotiated contracts, and the licences that
   grant entitlements. All four new tables are visible ONLY to explicitly
   authorized platform administrators (rows in the `admins` table). Every
   change to an account, contract, or licence is recorded automatically in a
   commercial audit trail capturing who did it and when.

2. New tables
   - `enterprise_accounts` — the customer: legal company name, billing address,
     country, primary and technical contacts, account owner (an admin), the
     linked Stripe customer reference and the linked product organization.
   - `enterprise_contracts` — negotiated commercial terms: contract value,
     currency, start/end dates, billing frequency, payment terms, implementation
     and pilot fees, renewal terms, grace period, and contract state
     (draft / pending signature / executed / active / expired / terminated).
   - `enterprise_licences` — the entitlements a customer is authorized to use:
     authorized users, workspaces, departments/business units, AI consumption,
     decision governance capabilities, approval workflows, reporting, support
     level, contractual access period, and licence kind (paid pilot, full,
     expansion, or authorized demonstration environment).
   - `enterprise_commercial_audit` — append-only trail of every change.

3. Security changes
   - Row Level Security ENABLED on all four tables; every policy is restricted
     TO authenticated AND requires membership of the `admins` table. Anonymous
     visitors and ordinary users (including organization admins) have no
     access: the Data API rejects them.
   - Grants: authenticated admins may SELECT/INSERT/UPDATE the commercial
     tables (no DELETE — records are corrected, not erased). The audit table
     accepts SELECT/INSERT only.
   - `provision_enterprise_licence` and `enterprise_licence_action` are
     SECURITY DEFINER RPCs that re-verify admin membership server-side, pin
     search_path, and enforce the licence state machine in the database so a
     licence can never be activated by tampering with the client.
   - Trigger functions writing the audit trail have EXECUTE revoked from
     anon/authenticated — they run only as triggers.

4. Important notes
   - Marking an enquiry "Closed Won" does NOT activate anything. Licences are
     provisioned explicitly by an administrator and start in a
     "pending activation" state; only an explicit `activate` action (through
     the audited RPC) makes them active.
   - Existing subscriptions, Stripe webhooks, entitlements and decision
     governance are untouched. No Stripe invoices are created in this phase;
     `stripe_customer_id` on the account is a reference for Phase 3.
   - The `get_organization_licence` read RPC is the Phase 3+ enforcement
     hook: it resolves the active licence and entitlements for an
     organization without exposing any other commercial data.
*/

-- ── 1. Tables ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS enterprise_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_company_name text NOT NULL,
  billing_address text,
  country text,
  primary_contact_name text,
  primary_contact_email text,
  technical_contact_name text,
  technical_contact_email text,
  account_owner uuid REFERENCES public.admins(id) ON DELETE SET NULL,
  stripe_customer_id text,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  source_enquiry_id uuid UNIQUE REFERENCES public.enterprise_enquiries(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'prospect'
    CHECK (status IN ('prospect','onboarding','active','paused','churned')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enterprise_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE CASCADE,
  contract_value numeric(14,2),
  currency text NOT NULL DEFAULT 'GBP' CHECK (currency ~ '^[A-Z]{3}$'),
  start_date date,
  end_date date,
  billing_frequency text NOT NULL DEFAULT 'annual'
    CHECK (billing_frequency IN ('monthly','quarterly','annual','one_time')),
  payment_terms_days integer NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
  implementation_fee numeric(14,2),
  pilot_fee numeric(14,2),
  renewal_terms text,
  grace_period_days integer NOT NULL DEFAULT 0 CHECK (grace_period_days >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_signature','executed','active','expired','terminated')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enterprise_licences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid REFERENCES public.enterprise_contracts(id) ON DELETE SET NULL,
  account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  licence_type text NOT NULL DEFAULT 'full'
    CHECK (licence_type IN ('paid_pilot','full','expansion','demonstration')),
  authorized_users integer,
  max_workspaces integer,
  max_departments integer,
  ai_session_limit integer,
  governance_capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  support_level text NOT NULL DEFAULT 'standard'
    CHECK (support_level IN ('standard','priority','premium','dedicated')),
  access_start date,
  access_end date,
  status text NOT NULL DEFAULT 'pending_activation'
    CHECK (status IN ('pending_activation','active','suspended','expired','terminated')),
  notes text,
  activated_at timestamptz,
  suspended_at timestamptz,
  terminated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enterprise_commercial_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('account','contract','licence','licence_action')),
  entity_id uuid,
  account_id uuid,
  admin_id uuid REFERENCES public.admins(id) ON DELETE SET NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── 2. Indexes ────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_ent_accounts_org ON enterprise_accounts (organization_id);
CREATE INDEX IF NOT EXISTS idx_ent_accounts_enquiry ON enterprise_accounts (source_enquiry_id);
CREATE INDEX IF NOT EXISTS idx_ent_contracts_account ON enterprise_contracts (account_id);
CREATE INDEX IF NOT EXISTS idx_ent_licences_account ON enterprise_licences (account_id);
CREATE INDEX IF NOT EXISTS idx_ent_licences_org ON enterprise_licences (organization_id);
CREATE INDEX IF NOT EXISTS idx_ent_licences_status ON enterprise_licences (status);
CREATE INDEX IF NOT EXISTS idx_ent_audit_created ON enterprise_commercial_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ent_audit_account ON enterprise_commercial_audit (account_id);

-- ── 3. Row Level Security (deny-by-default; admins only) ─────────────────

ALTER TABLE public.enterprise_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_commercial_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Platform admins can view enterprise accounts" ON public.enterprise_accounts;
CREATE POLICY "Platform admins can view enterprise accounts"
ON public.enterprise_accounts FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can create enterprise accounts" ON public.enterprise_accounts;
CREATE POLICY "Platform admins can create enterprise accounts"
ON public.enterprise_accounts FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can update enterprise accounts" ON public.enterprise_accounts;
CREATE POLICY "Platform admins can update enterprise accounts"
ON public.enterprise_accounts FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can view enterprise contracts" ON public.enterprise_contracts;
CREATE POLICY "Platform admins can view enterprise contracts"
ON public.enterprise_contracts FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can create enterprise contracts" ON public.enterprise_contracts;
CREATE POLICY "Platform admins can create enterprise contracts"
ON public.enterprise_contracts FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can update enterprise contracts" ON public.enterprise_contracts;
CREATE POLICY "Platform admins can update enterprise contracts"
ON public.enterprise_contracts FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can view enterprise licences" ON public.enterprise_licences;
CREATE POLICY "Platform admins can view enterprise licences"
ON public.enterprise_licences FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can update enterprise licences" ON public.enterprise_licences;
CREATE POLICY "Platform admins can update enterprise licences"
ON public.enterprise_licences FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can view commercial audit" ON public.enterprise_commercial_audit;
CREATE POLICY "Platform admins can view commercial audit"
ON public.enterprise_commercial_audit FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

DROP POLICY IF EXISTS "Platform admins can append commercial audit" ON public.enterprise_commercial_audit;
CREATE POLICY "Platform admins can append commercial audit"
ON public.enterprise_commercial_audit FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()));

-- ── 4. Grants (Data API reachability; RLS narrows to admins) ──────────────

GRANT SELECT, INSERT, UPDATE ON public.enterprise_accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.enterprise_contracts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.enterprise_licences TO authenticated;
GRANT SELECT, INSERT ON public.enterprise_commercial_audit TO authenticated;

-- ── 5. Audit trail triggers ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.enterprise_commercial_audit_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_action text;
  v_account_id uuid;
  v_entity_type text;
BEGIN
  v_action := TG_ARGV[0];
  v_entity_type := CASE TG_TABLE_NAME
    WHEN 'enterprise_accounts' THEN 'account'
    WHEN 'enterprise_contracts' THEN 'contract'
    WHEN 'enterprise_licences' THEN 'licence'
    ELSE TG_TABLE_NAME
  END;

  v_account_id :=
    CASE TG_TABLE_NAME
      WHEN 'enterprise_accounts' THEN (CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END)
      WHEN 'enterprise_contracts' THEN (CASE WHEN TG_OP = 'DELETE' THEN OLD.account_id ELSE NEW.account_id END)
      WHEN 'enterprise_licences' THEN (CASE WHEN TG_OP = 'DELETE' THEN OLD.account_id ELSE NEW.account_id END)
      ELSE NULL
    END;

  INSERT INTO enterprise_commercial_audit (entity_type, entity_id, account_id, admin_id, action, details)
  VALUES (
    v_entity_type,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END,
    v_account_id,
    auth.uid(),
    v_action || '_' || lower(TG_OP),
    to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END)
  );
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_ent_accounts_audit ON public.enterprise_accounts;
CREATE TRIGGER trg_ent_accounts_audit
AFTER INSERT OR UPDATE ON public.enterprise_accounts
FOR EACH ROW EXECUTE FUNCTION public.enterprise_commercial_audit_write('account');

DROP TRIGGER IF EXISTS trg_ent_contracts_audit ON public.enterprise_contracts;
CREATE TRIGGER trg_ent_contracts_audit
AFTER INSERT OR UPDATE ON public.enterprise_contracts
FOR EACH ROW EXECUTE FUNCTION public.enterprise_commercial_audit_write('contract');

DROP TRIGGER IF EXISTS trg_ent_licences_audit ON public.enterprise_licences;
CREATE TRIGGER trg_ent_licences_audit
AFTER INSERT OR UPDATE ON public.enterprise_licences
FOR EACH ROW EXECUTE FUNCTION public.enterprise_commercial_audit_write('licence');

-- ── 6. Admin-gated RPCs (licence provisioning + controlled lifecycle) ─────

CREATE OR REPLACE FUNCTION public.provision_enterprise_licence(
  p_account_id uuid,
  p_licence_type text,
  p_contract_id uuid DEFAULT NULL,
  p_organization_id uuid DEFAULT NULL,
  p_authorized_users integer DEFAULT NULL,
  p_max_workspaces integer DEFAULT NULL,
  p_max_departments integer DEFAULT NULL,
  p_ai_session_limit integer DEFAULT NULL,
  p_governance_capabilities jsonb DEFAULT '{}'::jsonb,
  p_support_level text DEFAULT 'standard',
  p_access_start date DEFAULT NULL,
  p_access_end date DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_licence_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM admins WHERE admins.id = auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_licence_type NOT IN ('paid_pilot','full','expansion','demonstration') THEN
    RAISE EXCEPTION 'Invalid licence type';
  END IF;
  IF p_support_level NOT IN ('standard','priority','premium','dedicated') THEN
    RAISE EXCEPTION 'Invalid support level';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM enterprise_accounts WHERE id = p_account_id) THEN
    RAISE EXCEPTION 'Account not found';
  END IF;

  INSERT INTO enterprise_licences (
    contract_id, account_id, organization_id, licence_type,
    authorized_users, max_workspaces, max_departments, ai_session_limit,
    governance_capabilities, support_level, access_start, access_end, notes
  ) VALUES (
    p_contract_id, p_account_id, p_organization_id, p_licence_type,
    p_authorized_users, p_max_workspaces, p_max_departments, p_ai_session_limit,
    p_governance_capabilities, p_support_level, p_access_start, p_access_end, p_notes
  ) RETURNING id INTO v_licence_id;

  -- Licence starts in 'pending_activation': activation is a separate,
  -- explicit, audited action. Nothing is activated merely by provisioning.

  INSERT INTO enterprise_commercial_audit (entity_type, entity_id, account_id, admin_id, action, details)
  VALUES ('licence_action', v_licence_id, p_account_id, auth.uid(), 'licence_provisioned',
    jsonb_build_object('licence_type', p_licence_type, 'status', 'pending_activation'));

  RETURN v_licence_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enterprise_licence_action(
  p_licence_id uuid,
  p_action text,
  p_months integer DEFAULT NULL,
  p_new_authorized_users integer DEFAULT NULL,
  p_new_max_workspaces integer DEFAULT NULL,
  p_new_max_departments integer DEFAULT NULL,
  p_new_ai_session_limit integer DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_licence enterprise_licences%ROWTYPE;
  v_new_status text;
  v_new_end date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM admins WHERE admins.id = auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO v_licence FROM enterprise_licences WHERE id = p_licence_id;
  IF v_licence.id IS NULL THEN
    RAISE EXCEPTION 'Licence not found';
  END IF;

  CASE p_action
    WHEN 'activate' THEN
      IF v_licence.status NOT IN ('pending_activation') THEN
        RAISE EXCEPTION 'Licence cannot be activated from status %', v_licence.status;
      END IF;
      v_new_status := 'active';
      UPDATE enterprise_licences
      SET status = 'active', activated_at = now(), updated_at = now()
      WHERE id = p_licence_id;
    WHEN 'suspend' THEN
      IF v_licence.status <> 'active' THEN
        RAISE EXCEPTION 'Only active licences can be suspended';
      END IF;
      v_new_status := 'suspended';
      UPDATE enterprise_licences
      SET status = 'suspended', suspended_at = now(), updated_at = now()
      WHERE id = p_licence_id;
    WHEN 'reactivate' THEN
      IF v_licence.status NOT IN ('suspended','expired') THEN
        RAISE EXCEPTION 'Licence cannot be reactivated from status %', v_licence.status;
      END IF;
      v_new_status := 'active';
      UPDATE enterprise_licences
      SET status = 'active', suspended_at = NULL, updated_at = now()
      WHERE id = p_licence_id;
    WHEN 'renew' THEN
      IF v_licence.status NOT IN ('active','expired','suspended') THEN
        RAISE EXCEPTION 'Licence cannot be renewed from status %', v_licence.status;
      END IF;
      IF p_months IS NULL OR p_months < 1 OR p_months > 60 THEN
        RAISE EXCEPTION 'Renewal period must be between 1 and 60 months';
      END IF;
      v_new_end := COALESCE(
        GREATEST(v_licence.access_end, CURRENT_DATE),
        CURRENT_DATE
      ) + (p_months || ' months')::interval;
      v_new_status := 'active';
      UPDATE enterprise_licences
      SET status = 'active', access_end = v_new_end, suspended_at = NULL, updated_at = now()
      WHERE id = p_licence_id;
    WHEN 'expand' THEN
      IF v_licence.status NOT IN ('active','suspended','pending_activation') THEN
        RAISE EXCEPTION 'Licence cannot be expanded from status %', v_licence.status;
      END IF;
      v_new_status := v_licence.status;
      UPDATE enterprise_licences
      SET authorized_users = COALESCE(p_new_authorized_users, authorized_users),
          max_workspaces = COALESCE(p_new_max_workspaces, max_workspaces),
          max_departments = COALESCE(p_new_max_departments, max_departments),
          ai_session_limit = COALESCE(p_new_ai_session_limit, ai_session_limit),
          licence_type = CASE WHEN v_licence.licence_type = 'paid_pilot' THEN 'expansion' ELSE v_licence.licence_type END,
          updated_at = now()
      WHERE id = p_licence_id;
    WHEN 'terminate' THEN
      IF v_licence.status IN ('terminated') THEN
        RAISE EXCEPTION 'Licence is already terminated';
      END IF;
      v_new_status := 'terminated';
      UPDATE enterprise_licences
      SET status = 'terminated', terminated_at = now(), updated_at = now()
      WHERE id = p_licence_id;
    ELSE
      RAISE EXCEPTION 'Unknown licence action';
  END CASE;

  INSERT INTO enterprise_commercial_audit (entity_type, entity_id, account_id, admin_id, action, details)
  VALUES ('licence_action', p_licence_id, v_licence.account_id, auth.uid(), 'licence_' || p_action,
    jsonb_build_object(
      'previous_status', v_licence.status,
      'new_status', v_new_status,
      'months', p_months,
      'new_authorized_users', p_new_authorized_users,
      'new_max_workspaces', p_new_max_workspaces,
      'new_max_departments', p_new_max_departments,
      'new_ai_session_limit', p_new_ai_session_limit
  ));

  RETURN v_new_status;
END;
$function$;

-- ── 7. Enforcement read hook (Phase 3+): resolve active licence for an org ─

CREATE OR REPLACE FUNCTION public.get_organization_licence(p_organization_id uuid)
RETURNS TABLE(
  licence_id uuid,
  licence_type text,
  authorized_users integer,
  max_workspaces integer,
  max_departments integer,
  ai_session_limit integer,
  governance_capabilities jsonb,
  support_level text,
  access_end date,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT l.id, l.licence_type, l.authorized_users, l.max_workspaces,
         l.max_departments, l.ai_session_limit, l.governance_capabilities,
         l.support_level, l.access_end, l.status
  FROM enterprise_licences l
  WHERE l.organization_id = p_organization_id
    AND l.status = 'active'
    AND (l.access_end IS NULL OR l.access_end >= CURRENT_DATE)
    AND (l.access_start IS NULL OR l.access_start <= CURRENT_DATE)
  ORDER BY l.updated_at DESC
  LIMIT 1;
$function$;

-- ── 8. Privilege hygiene on helper functions ──────────────────────────────

REVOKE EXECUTE ON FUNCTION public.enterprise_commercial_audit_write FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.provision_enterprise_licence FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.enterprise_licence_action FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_organization_licence FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_enterprise_licence TO authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_licence_action TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_organization_licence TO authenticated;
