/**
 * Phase 2B — Enterprise Entitlement Enforcement tests.
 *
 * Source-inspection tests verifying:
 * 1. The entitlement engine migration exists and defines the resolver,
 *    metering, seat checks, workspace slots and alerts with correct security.
 * 2. Licence lifecycle semantics are enforced server-side (pending grants
 *    nothing, grace blocks provisioning only, termination preserves data).
 * 3. Edge functions gate workspace creation, AI consumption and capabilities
 *    on the entitlement engine, failing open only on infrastructure errors.
 * 4. Invitations respect seat limits and the grace period.
 * 5. Admin and customer-facing views exist, expose no commercial values to
 *    customers, and modify nothing directly (lifecycle RPCs only).
 * 6. Limit-reached UX routes to Enterprise Sales, never public pricing.
 * 7. Customer access (subscriptions, trials, Stripe, governance) is preserved.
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

function readEdgeFunction(name: string): string {
  return readFileSync(join(process.cwd(), 'supabase', 'functions', name, 'index.ts'), 'utf-8');
}

const MIG = readMigration('enterprise_entitlement_engine');
const AI_CHAT = readEdgeFunction('workspace-ai-chat');
const CREATE_WS = readEdgeFunction('create-workspace');

// ─── 1. Entitlement engine migration ────────────────────────────────────────

describe('Entitlement engine migration — structure', () => {
  it('exists with a detailed header', () => {
    expect(MIG.length).toBeGreaterThan(10000);
    expect(MIG).toMatch(/#\s+Phase 2B — Centralized Enterprise Entitlement Engine/);
  });

  it('creates the metering and alert tables with RLS enabled and no public policies', () => {
    for (const table of ['enterprise_ai_session_log', 'enterprise_entitlement_usage', 'enterprise_usage_alerts']) {
      expect(MIG).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(MIG).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    }
    // Deny-by-default: no policy grants on the metering tables.
    expect(MIG).not.toMatch(/ON public\.enterprise_ai_session_log FOR (SELECT|INSERT|UPDATE|DELETE)/);
    expect(MIG).not.toMatch(/ON public\.enterprise_entitlement_usage FOR (SELECT|INSERT|UPDATE|DELETE)/);
  });

  it('defines a single internal resolver with execution locked down', () => {
    expect(MIG).toContain('CREATE OR REPLACE FUNCTION public._enterprise_entitlement_core(p_organization_id uuid)');
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public._enterprise_entitlement_core(uuid) FROM PUBLIC, anon, authenticated, service_role');
  });

  it('exposes authorized wrappers only to the intended roles', () => {
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.resolve_organization_entitlement(uuid) TO authenticated');
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.get_organization_entitlement_summary(uuid) TO authenticated');
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.list_enterprise_entitlements_admin() TO authenticated');
    for (const fn of [
      'resolve_organization_entitlement_system(uuid)',
      'enterprise_has_capability(uuid, text)',
      'enterprise_check_workspace_slot(uuid)',
      'enterprise_check_invite_seat(uuid)',
      'enterprise_consume_ai_session(uuid, uuid, uuid, text)',
      'enterprise_evaluate_usage_alerts(uuid, date)',
    ]) {
      expect(MIG).toContain(`REVOKE EXECUTE ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated`);
    }
    // Enforcement functions callable only by the service role (edge functions);
    // the alerts evaluator is invoked inside the consume function, not by a client.
    for (const fn of [
      'resolve_organization_entitlement_system(uuid)',
      'enterprise_has_capability(uuid, text)',
      'enterprise_check_workspace_slot(uuid)',
      'enterprise_check_invite_seat(uuid)',
      'enterprise_consume_ai_session(uuid, uuid, uuid, text)',
    ]) {
      expect(MIG).toContain(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role`);
    }
  });

  it('pins search_path on every SECURITY DEFINER function', () => {
    // Each SECURITY DEFINER definition is immediately followed by its pinned search_path.
    const definerCount = (MIG.match(/SECURITY DEFINER\n/g) ?? []).length;
    expect(definerCount).toBeGreaterThanOrEqual(10);
    expect((MIG.match(/SET search_path/g) ?? []).length).toBeGreaterThanOrEqual(definerCount);
  });
});

// ─── 2. Precedence and lifecycle semantics ──────────────────────────────────

describe('Entitlement engine — precedence and lifecycle', () => {
  it('documents and implements the expansion-supplements-base model', () => {
    expect(MIG).toMatch(/Expansions SUPPLEMENT the base/i);
    // Expansion adds to limits rather than replacing them.
    expect(MIG).toMatch(/v_max_departments := COALESCE\(v_max_departments, 0\) \+ v_exp\.max_departments/);
  });

  it('treats pending and terminated licences as granting nothing', () => {
    // Only active licences count as the base; effective status resolves to none.
    expect(MIG).toMatch(/v_effective_status/);
    expect(MIG).toMatch(/'none'/);
    expect(MIG).not.toMatch(/status = 'pending_activation'[^"]*active/);
  });

  it('grace period blocks new provisioning but preserves access', () => {
    expect(MIG).toContain("'reason', 'grace_period_no_new_provisioning'");
    // Grace exists in both workspace and seat checks.
    expect((MIG.match(/grace_period_no_new_provisioning/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('never deletes customer data on licence state changes', () => {
    expect(MIG).not.toMatch(/DELETE FROM public\.(workspaces|organization_members|decisions|evidence)/i);
    expect(MIG).not.toMatch(/TRUNCATE/i);
  });

  it('documents unenforceable capabilities instead of hiding them', () => {
    expect(MIG).toMatch(/documented limitation/i);
  });
});

// ─── 3. Edge function enforcement ───────────────────────────────────────────

describe('Edge functions — entitlement gates', () => {
  it('workspace creation checks a workspace slot atomically per organization', () => {
    expect(CREATE_WS).toContain('"enterprise_check_workspace_slot"');
    expect(CREATE_WS).toContain('p_organization_id: organization_id');
    expect(CREATE_WS).toContain('WORKSPACE_LIMIT_REACHED');
    expect(CREATE_WS).toContain('LICENCE_GRACE_PERIOD');
    expect(CREATE_WS).toContain('LICENCE_INACTIVE');
    expect(CREATE_WS).toContain('contactEnterpriseSales: true');
  });

  it('workspace creation fails open only on infrastructure errors, with logging', () => {
    expect(CREATE_WS).toContain('console.error("enterprise_check_workspace_slot error:"');
  });

  it('AI chat reserves an enterprise session atomically and gates War Room capability', () => {
    // Phase 2B.1: reservation before spend, finalized or reconciled after.
    expect(AI_CHAT).toContain('"enterprise_reserve_ai_session"');
    expect(AI_CHAT).toContain('"enterprise_finalize_ai_consumption"');
    expect(AI_CHAT).toContain('"enterprise_reconcile_ai_consumption"');
    expect(AI_CHAT).not.toContain('"enterprise_consume_ai_session"');
    expect(AI_CHAT).toContain('AI_ALLOWANCE_REACHED');
    expect(AI_CHAT).toContain('"enterprise_has_capability"');
    expect(AI_CHAT).toContain('CAPABILITY_NOT_LICENSED');
    expect(AI_CHAT).toContain('contactEnterpriseSales: true');
  });

  it('existing per-user and per-workspace metering is preserved alongside enterprise metering', () => {
    expect(AI_CHAT).toContain('DAILY_MESSAGE_LIMIT = 100');
    expect(AI_CHAT).toContain('consume_war_room_session');
  });

  it('rejections use professional messages with no public pricing', () => {
    for (const src of [CREATE_WS, AI_CHAT]) {
      expect(src).toMatch(/Contact Enterprise Sales|organization administrator/);
    }
    // Rejection messages themselves carry no pricing.
    const rejectionTexts = [CREATE_WS, AI_CHAT]
      .map(s => s.match(/error[:"]?[^;]*Contact Enterprise Sales[^;"]*/g) ?? [])
      .flat();
    for (const text of rejectionTexts) {
      expect(text).not.toMatch(/\$\d/);
    }
  });
});

// ─── 4. Invitations and seat limits ─────────────────────────────────────────

describe('Invitations — seat and grace enforcement', () => {
  it('seat check counts members plus pending unexpired invitations', () => {
    expect(MIG).toMatch(/organization_members[\s\S]{0,200}UNION ALL[\s\S]{0,200}organization_invites/);
    expect(MIG).toMatch(/accepted_at IS NULL AND oi\.expires_at > now\(\)/);
  });

  it('serializes concurrent seat checks with an advisory lock', () => {
    expect(MIG).toMatch(/pg_advisory_xact_lock\(hashtext\('ent_seat_' \|\| p_organization_id::text\)\)/);
    expect(MIG).toMatch(/pg_advisory_xact_lock\(hashtext\('ent_ws_' \|\| p_organization_id::text\)\)/);
  });

  it('invitations are skipped for organizations without a licence', () => {
    // v_seat_max stays NULL when there is no licence — check stays skipped.
    expect(MIG).toMatch(/IF v_seat_max IS NOT NULL THEN/);
  });

  it('does not let invitations activate licences or grant elevated roles silently', () => {
    expect(MIG).toMatch(/p_role NOT IN \('member', 'admin'\)/);
    expect(MIG).not.toMatch(/'owner'\s*\)?\s*--/);
  });
});

// ─── 5. Views and data exposure ─────────────────────────────────────────────

describe('Admin and customer views', () => {
  it('admin entitlements listing requires platform administrator access', () => {
    expect(MIG).toMatch(/Not authorized: platform administrator access required/);
  });

  it('customer summary exposes no commercial values', () => {
    const summary = MIG.slice(MIG.indexOf('get_organization_entitlement_summary'));
    expect(summary).not.toMatch(/contract_value|pilot_fee|implementation_fee/);
  });

  it('admin Entitlements & Usage tab renders consumption against limits and routes changes through the licence lifecycle', () => {
    const ui = readFileSync(join(process.cwd(), 'src/components/admin/EnterpriseCommercial.tsx'), 'utf-8');
    expect(ui).toContain("'entitlements'");
    expect(ui).toContain("supabase.rpc('list_enterprise_entitlements_admin')");
    expect(ui).toContain('% used');
    expect(ui).toContain('Contractual limits exceeded');
    // No direct licence writes from the entitlements view.
    expect(ui).not.toMatch(/from\('enterprise_licences'\)\.update/);
  });

  it('customer organization section is read-only and shows the sales contact', () => {
    const section = readFileSync(join(process.cwd(), 'src/components/EnterpriseLicenceSection.tsx'), 'utf-8');
    expect(section).toContain('Enterprise Licence & Usage');
    expect(section).toContain('Contact Enterprise Sales');
    expect(section).not.toMatch(/\.update\(|\.insert\(|\.delete\(/);
    expect(section).not.toMatch(/contract_value|pilot_fee|implementation_fee/);
    expect(section).not.toMatch(/\/pricing/);
  });

  it('customer section is hidden from plain members and rendered in the organization page', () => {
    const page = readFileSync(join(process.cwd(), 'src/pages/Organization.tsx'), 'utf-8');
    expect(page).toContain('EnterpriseLicenceSection');
    expect(page).toMatch(/canManageGovernance && currentOrg && \(\s*\n\s*<EnterpriseLicenceSection/);
  });
});

// ─── 6. Limit-reached UX ────────────────────────────────────────────────────

describe('Limit-reached UX', () => {
  it('workspace creation modal routes enterprise limits to Enterprise Sales, not pricing', () => {
    const modal = readFileSync(join(process.cwd(), 'src/components/CreateWorkspace.tsx'), 'utf-8');
    expect(modal).toContain('contactEnterpriseSales');
    expect(modal).toContain('Contact Enterprise Sales');
  });

  it('War Room chat surfaces enterprise limit and capability messages professionally', () => {
    const chat = readFileSync(join(process.cwd(), 'src/components/WorkspaceChat.tsx'), 'utf-8');
    expect(chat).toContain('json.contactEnterpriseSales');
    expect(chat).toContain('CAPABILITY_NOT_LICENSED');
  });
});

// ─── 7. Preservation of existing access ─────────────────────────────────────

describe('Preserved customer access', () => {
  it('workspace creation still honours Stripe, beta and complimentary grants', () => {
    expect(CREATE_WS).toContain('stripe_subscription_id');
    expect(CREATE_WS).toContain('beta_access_grants');
    expect(CREATE_WS).toContain('complimentary_access_grants');
  });

  it('the invitation auth hook migration remains present', () => {
    expect(existsSync(join(process.cwd(), 'supabase', 'migrations'))).toBe(true);
    const dir = join(process.cwd(), 'supabase', 'migrations');
    const hookFile = readdirSync(dir).find(f => f.includes('before_user_created_invitation_check'));
    expect(hookFile).toBeDefined();
  });

  it('never modifies historical commercial records', () => {
    // Migration must not UPDATE or DELETE existing licence/audit rows.
    expect(MIG).not.toMatch(/UPDATE public\.enterprise_(licences|accounts|contracts|commercial_audit)/);
    expect(MIG).not.toMatch(/DELETE FROM public\.enterprise_/);
  });

  it('alerts never break session metering when notification inserts fail', () => {
    expect(MIG).toMatch(/EXCEPTION WHEN OTHERS THEN\s+-- Alerting must never break session metering\.\s+NULL;/);
  });

  it('AI session metering is idempotent and concurrency-safe', () => {
    expect(MIG).toMatch(/idempotency_key/);
    expect(MIG).toMatch(/FOR UPDATE/);
    expect(MIG).toMatch(/UNIQUE/);
  });
});
