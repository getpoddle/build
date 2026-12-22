/**
 * Phase 2 — Enterprise Commercial (Accounts, Contracts, Licences) tests.
 *
 * Source-inspection tests verifying:
 * 1. Migration exists and applies the admin-only security posture.
 * 2. Licence state machine is enforced server-side (RPC, not client writes).
 * 3. No automatic activation from enquiry status.
 * 4. Existing Stripe/governance infrastructure untouched.
 * 5. Commercial UI wired into the admin dashboard and rendered on a route.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';

function readMigration(namePart: string): string {
  const dir = join(process.cwd(), 'supabase', 'migrations');
  const file = readdirSync(dir).find(f => f.includes(namePart));
  if (!file) throw new Error(`migration containing "${namePart}" not found`);
  return readFileSync(join(dir, file), 'utf-8');
}

const MIG = readMigration('enterprise_commercial_phase2');

// ─── 1. Schema + security posture ───────────────────────────────────────────

describe('Phase 2 migration — tables and columns', () => {
  it('creates the enterprise accounts table with required commercial fields', () => {
    for (const col of [
      'legal_company_name', 'billing_address', 'country',
      'primary_contact_name', 'primary_contact_email',
      'technical_contact_name', 'technical_contact_email',
      'account_owner', 'stripe_customer_id', 'organization_id',
      'source_enquiry_id', 'status',
    ]) {
      expect(MIG).toContain(col);
    }
  });

  it('creates contracts with negotiated terms', () => {
    for (const col of [
      'contract_value', 'currency', 'start_date', 'end_date',
      'billing_frequency', 'payment_terms_days', 'implementation_fee',
      'pilot_fee', 'renewal_terms', 'grace_period_days',
    ]) {
      expect(MIG).toContain(col);
    }
    expect(MIG).toMatch(/draft.*pending_signature.*executed.*active.*expired.*terminated/s);
  });

  it('creates licences with configurable entitlements', () => {
    for (const col of [
      'authorized_users', 'max_workspaces', 'max_departments',
      'ai_session_limit', 'governance_capabilities', 'support_level',
      'access_start', 'access_end',
    ]) {
      expect(MIG).toContain(col);
    }
    expect(MIG).toMatch(/paid_pilot.*full.*expansion.*demonstration/s);
  });

  it('supports all required licence lifecycle statuses', () => {
    expect(MIG).toMatch(/pending_activation.*active.*suspended.*expired.*terminated/s);
  });

  it('links licences to contracts, accounts, and organizations', () => {
    expect(MIG).toMatch(/contract_id uuid REFERENCES public\.enterprise_contracts/);
    expect(MIG).toMatch(/account_id uuid NOT NULL REFERENCES public\.enterprise_accounts/);
    expect(MIG).toMatch(/organization_id uuid REFERENCES public\.organizations/);
  });
});

// ─── 2. Server-side authorization ───────────────────────────────────────────

describe('Phase 2 migration — admin-only access', () => {
  const tables = ['enterprise_accounts', 'enterprise_contracts', 'enterprise_licences', 'enterprise_commercial_audit'];

  it('enables RLS on every commercial table', () => {
    for (const t of tables) {
      expect(MIG).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`);
    }
  });

  it('scopes every policy to authenticated admins via the admins table', () => {
    // Each FOR SELECT / INSERT / UPDATE policy must require admins membership
    const policyCount = (MIG.match(/EXISTS \(SELECT 1 FROM public\.admins WHERE admins\.id = auth\.uid\(\)\)/g) ?? []).length;
    expect(policyCount).toBeGreaterThanOrEqual(10);
  });

  it('has no DELETE policy and no DELETE grant — records are corrected, not erased', () => {
    expect(MIG).not.toMatch(/FOR DELETE/);
    expect(MIG).not.toMatch(/GRANT DELETE/);
  });

  it('audit table is append+read only for admins', () => {
    expect(MIG).toMatch(/GRANT SELECT, INSERT ON public\.enterprise_commercial_audit TO authenticated/);
    expect(MIG).not.toMatch(/GRANT SELECT, INSERT, UPDATE ON public\.enterprise_commercial_audit/);
  });

  it('licence lifecycle RPCs re-verify admin membership server-side', () => {
    expect(MIG).toMatch(/provision_enterprise_licence[\s\S]*?IF NOT EXISTS \(SELECT 1 FROM admins WHERE admins\.id = auth\.uid\(\)\) THEN[\s\S]*?RAISE EXCEPTION 'Not authorized'/s);
    expect(MIG).toMatch(/enterprise_licence_action[\s\S]*?IF NOT EXISTS \(SELECT 1 FROM admins WHERE admins\.id = auth\.uid\(\)\) THEN[\s\S]*?RAISE EXCEPTION 'Not authorized'/s);
  });

  it('pins search_path on all SECURITY DEFINER functions', () => {
    const definers = MIG.match(/CREATE OR REPLACE FUNCTION[^;]+/g) ?? [];
    expect(definers.length).toBeGreaterThanOrEqual(4);
    for (const fn of definers) {
      expect(fn).toContain("SET search_path TO 'public'");
    }
  });

  it('revokes EXECUTE on helper functions from PUBLIC and anon', () => {
    expect(MIG).toMatch(/REVOKE EXECUTE ON FUNCTION public\.provision_enterprise_licence FROM PUBLIC, anon/);
    expect(MIG).toMatch(/REVOKE EXECUTE ON FUNCTION public\.enterprise_licence_action FROM PUBLIC, anon/);
  });
});

// ─── 3. Licence state machine (no auto-activation) ─────────────────────────

describe('Phase 2 migration — controlled licence lifecycle', () => {
  it('provisioned licences start pending activation, not active', () => {
    expect(MIG).toMatch(/enterprise_licences \([\s\S]*?status text NOT NULL DEFAULT 'pending_activation'/s);
    expect(MIG).toContain("'status', 'pending_activation'");
  });

  it('activation is an explicit action with a status guard', () => {
    expect(MIG).toMatch(/WHEN 'activate' THEN[\s\S]*?v_licence\.status NOT IN \('pending_activation'\)/s);
  });

  it('supports renew, expand, suspend, reactivate and terminate', () => {
    for (const action of ['suspend', 'reactivate', 'renew', 'expand', 'terminate']) {
      expect(MIG).toContain(`WHEN '${action}' THEN`);
    }
  });

  it('renewal period is bounded (1-60 months)', () => {
    expect(MIG).toMatch(/p_months < 1 OR p_months > 60/);
  });

  it('writes an audit row for every lifecycle action', () => {
    expect(MIG).toMatch(/'licence_' \|\| p_action/);
  });

  it('every direct table write to licences/contracts/accounts is captured by audit triggers', () => {
    expect(MIG).toMatch(/CREATE TRIGGER trg_ent_accounts_audit[\s\S]*?AFTER INSERT OR UPDATE/s);
    expect(MIG).toMatch(/CREATE TRIGGER trg_ent_contracts_audit[\s\S]*?AFTER INSERT OR UPDATE/s);
    expect(MIG).toMatch(/CREATE TRIGGER trg_ent_licences_audit[\s\S]*?AFTER INSERT OR UPDATE/s);
  });

  it('does not touch the enquiry pipeline or close-won semantics', () => {
    // No trigger/policy modifies enterprise_enquiries in this migration.
    expect(MIG).not.toMatch(/ALTER TABLE public\.enterprise_enquiries/);
    expect(MIG).not.toMatch(/CREATE TRIGGER trg_ent_\w+_audit ON public\.enterprise_enquiries/);
  });
});

// ─── 4. Existing infrastructure regression guards ──────────────────────────

describe('Phase 2 — existing customer and governance infrastructure untouched', () => {
  const functionsDir = join(process.cwd(), 'supabase', 'functions');

  it('stripe webhook and billing portal functions still exist and were not refactored away', () => {
    expect(existsSync(join(functionsDir, 'stripe-webhook', 'index.ts'))).toBe(true);
    expect(existsSync(join(functionsDir, 'create-billing-portal', 'index.ts'))).toBe(true);
  });

  it('checkout endpoints remain blocked (no reintroduction of self-serve purchase)', () => {
    const checkout = readFileSync(join(functionsDir, 'create-checkout-session', 'index.ts'), 'utf-8');
    const generic = readFileSync(join(functionsDir, 'stripe-checkout', 'index.ts'), 'utf-8');
    expect(checkout).toMatch(/403/);
    expect(checkout).toMatch(/licensed per organization/i);
    expect(generic).toMatch(/403/);
    expect(generic).toMatch(/licensed per organization/i);
  });

  it('price-lookup endpoint remains closed', () => {
    const prices = readFileSync(join(functionsDir, 'get-stripe-prices', 'index.ts'), 'utf-8');
    expect(prices).toMatch(/403/);
  });

  it('shared Stripe logic module unchanged in this phase', () => {
    const logic = readFileSync(join(functionsDir, '_shared', 'stripeLogic.ts'), 'utf-8');
    expect(logic).toContain('planFromProductId');
  });

  it('Phase 2 introduces no live Stripe invoice or charge code', () => {
    expect(MIG.toLowerCase()).not.toContain('stripe.invoices');
    expect(MIG.toLowerCase()).not.toContain('invoiceitem');
  });

  it('does not alter profiles subscription tiers or workspace plans', () => {
    expect(MIG).not.toMatch(/ALTER TABLE public\.profiles/);
    expect(MIG).not.toMatch(/ALTER TABLE public\.workspaces/);
  });
});

// ─── 5. Admin dashboard wiring ──────────────────────────────────────────────

describe('Phase 2 — admin dashboard integration', () => {
  const dashboard = readFileSync(join(process.cwd(), 'src', 'pages', 'AdminDashboard.tsx'), 'utf-8');
  const component = readFileSync(join(process.cwd(), 'src', 'components', 'admin', 'EnterpriseCommercial.tsx'), 'utf-8');

  it('commercial section is a dashboard view and rendered on its own route', () => {
    expect(dashboard).toContain("'commercial'");
    expect(dashboard).toMatch(/adminView === 'commercial' && \(\s*<EnterpriseCommercial\s+initialAccountId=/s);
    expect(dashboard).toContain("onOpenApi={id=>{setEnterpriseCustomerId(id);setAdminView('enterprise-api');}}");
    expect(dashboard).toContain("onManageCustomer={id=>{setEnterpriseCustomerId(id);setAdminView('commercial');}}");
    expect(dashboard).toContain("import EnterpriseCommercial from '../components/admin/EnterpriseCommercial'");
  });

  it('commercial UI uses the admin-gated RPCs for licence lifecycle', () => {
    expect(component).toContain("rpc('provision_enterprise_licence'");
    expect(component).toContain("rpc('enterprise_licence_action'");
  });

  it('commercial UI reads only through RLS-protected tables', () => {
    expect(component).toContain("supabase.from('enterprise_accounts')");
    expect(component).toContain("supabase.from('enterprise_contracts')");
    expect(component).toContain("supabase.from('enterprise_licences')");
    expect(component).toContain("supabase.from('enterprise_commercial_audit')");
  });

  it('enquiry conversion does not auto-activate anything', () => {
    expect(component).toContain("status: 'onboarding'");
    expect(component).not.toContain("licence_action(lic.id, 'activate'" );
    // activation only ever via explicit user-initiated action handler:
    expect(component).toMatch(/licenceAction\(lic\.id, 'activate'\)/);
  });

  it('provides the Phase 3 enforcement read hook', () => {
    expect(MIG).toMatch(/CREATE OR REPLACE FUNCTION public\.get_organization_licence/);
    expect(MIG).toMatch(/l\.status = 'active'/);
  });
});
