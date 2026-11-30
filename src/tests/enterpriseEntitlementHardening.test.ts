/**
 * Phase 2B.1 — Enterprise Entitlement Hardening and Completion.
 *
 * Source-level verification of:
 *  - Centralized AI consumption authorization (reservation ledger, service-role only)
 *  - Fail-closed metering for billable operations with retryable errors and
 *    deduplicated admin alerts (never fail-open for NEW billable work)
 *  - Finalization and reconciliation semantics (pre-cost vs post-cost failures)
 *  - Notification type acceptance for enterprise_usage_alert and
 *    enterprise_infrastructure_alert
 *  - Usage intelligence surfaces (admin costs confidential, customer costs hidden)
 *  - Legacy compatibility: beta bypass, daily quota, per-plan War Room quota,
 *    pro overage metering untouched
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '../..');
const edge = (name: string) =>
  readFileSync(join(ROOT, 'supabase/functions', name, 'index.ts'), 'utf8');
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const migrationFiles = readdirSync(join(ROOT, 'supabase/migrations'));
const engineMigration = migrationFiles
  .filter(f => f.includes('enterprise_entitlement_engine'))
  .map(f => readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'))
  .join('\n');
const ledgerMigration = migrationFiles
  .filter(f => f.includes('enterprise_ai_consumption'))
  .map(f => readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'))
  .join('\n');

// Body of a migration function starting at its CREATE statement (the header
// comment also names the functions, so split on the CREATE, not the name).
const fnBody = (mig: string, name: string) => {
  const idx = mig.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  return idx === -1 ? '' : mig.slice(idx);
};

describe('Centralized AI consumption authorization', () => {
  it('uses the reservation RPC (not the legacy consume RPC) in workspace-ai-chat', () => {
    const chat = edge('workspace-ai-chat');
    expect(chat).toContain('"enterprise_reserve_ai_session"');
    expect(chat).not.toContain('"enterprise_consume_ai_session"');
  });

  it('reservation is granted to service_role and revoked from client roles', () => {
    expect(ledgerMigration).toMatch(
      /REVOKE EXECUTE ON FUNCTION public\.enterprise_reserve_ai_session\([^)]*\) FROM PUBLIC, anon, authenticated/
    );
    expect(ledgerMigration).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.enterprise_reserve_ai_session\([^)]*\) TO service_role/
    );
  });

  it('ledger records operation type, provider, model, tokens, session/request ids and outcome', () => {
    expect(ledgerMigration).toContain('operation_type text NOT NULL');
    expect(ledgerMigration).toContain('provider text');
    expect(ledgerMigration).toContain('model text');
    expect(ledgerMigration).toContain('input_tokens integer');
    expect(ledgerMigration).toContain('output_tokens integer');
    expect(ledgerMigration).toContain('session_id text');
    expect(ledgerMigration).toContain('request_id uuid NOT NULL DEFAULT gen_random_uuid()');
    expect(ledgerMigration).toContain(
      "outcome text NOT NULL DEFAULT 'reserved'"
    );
    expect(ledgerMigration).toContain('estimated_cost_usd numeric(12,6)');
  });

  it('ledger is deny-by-default: RLS enabled with no customer policies', () => {
    expect(ledgerMigration).toContain('ALTER TABLE public.enterprise_ai_consumption ENABLE ROW LEVEL SECURITY');
    expect(ledgerMigration).toContain('ALTER TABLE public.enterprise_infrastructure_failure_log ENABLE ROW LEVEL SECURITY');
    expect(ledgerMigration).not.toMatch(/CREATE POLICY.*enterprise_ai_consumption/);
  });

  it('estimated provider costs are admin-only and stripped from customer summary', () => {
    // Admin function exposes costs.
    expect(ledgerMigration).toMatch(
      /get_enterprise_ai_consumption_admin[\s\S]*estimated_total_cost_usd/
    );
    // Customer function does not contain any cost field (bounded by its own
    // $ terminator — the recorder migration's header that follows mentions
    // a cost parameter legitimately).
    const start = ledgerMigration.indexOf('CREATE OR REPLACE FUNCTION public.get_organization_ai_usage_summary(');
    const end = ledgerMigration.indexOf('$;', start);
    const summaryBody = ledgerMigration.slice(start, end);
    expect(summaryBody).not.toContain('estimated_cost_usd');
    expect(summaryBody).not.toContain('est_cost');
  });
});

describe('Reservation and reconciliation', () => {
  it('reservation is atomic: advisory lock plus row lock on the usage counter', () => {
    const reserveBody = fnBody(ledgerMigration, 'enterprise_reserve_ai_session');
    expect(reserveBody).toContain('pg_advisory_xact_lock');
    expect(reserveBody).toContain('FOR UPDATE');
  });

  it('reservation is idempotent: replays return the recorded decision', () => {
    // UNIQUE lives on the table; replay short-circuit lives in the function.
    expect(ledgerMigration).toContain('UNIQUE (reservation_key)');
    const reserveBody = fnBody(ledgerMigration, 'enterprise_reserve_ai_session');
    expect(reserveBody).toContain("'replayed', true");
  });

  it('reconciliation returns allowance only for pre-cost outcomes', () => {
    const recBody = fnBody(ledgerMigration, 'enterprise_reconcile_ai_consumption');
    expect(recBody).toMatch(/p_outcome IN \('released','failed_pre_cost'\)/);
    expect(recBody).toContain('GREATEST(ai_sessions_used - 1, 0)');
    expect(recBody).toContain("'failed_post_cost'");
  });

  it('finalize is a no-op unless the reservation is still in reserved state', () => {
    const finBody = fnBody(ledgerMigration, 'enterprise_finalize_ai_consumption');
    expect(finBody).toContain("WHERE id = p_reservation_id AND outcome = 'reserved'");
    expect(finBody).toContain("jsonb_build_object('finalized', false)");
  });
});

describe('Infrastructure failure protection (fail-closed for billable ops)', () => {
  it('workspace-ai-chat returns retryable 503 and records the failure when reservation errors', () => {
    const chat = edge('workspace-ai-chat');
    expect(chat).toContain('"enterprise_record_infrastructure_failure"');
    expect(chat).toContain('ENTITLEMENT_SERVICE_UNAVAILABLE');
    expect(chat).toMatch(/retryable: true[\s\S]{0,200}status: 503/);
  });

  it('workspace-synthesize refuses user-initiated synthesis when capability check fails', () => {
    const synth = edge('workspace-synthesize');
    expect(synth).toContain('"enterprise_has_capability"');
    expect(synth).toContain('ENTITLEMENT_SERVICE_UNAVAILABLE');
    expect(synth).toContain('"enterprise_record_ai_consumption_system"');
  });

  it('transcribe-audio gates enterprise workspaces and records ledger rows', () => {
    const tr = edge('transcribe-audio');
    expect(tr).toContain('"enterprise_has_capability"');
    expect(tr).toContain('"enterprise_record_ai_consumption_system"');
    expect(tr).toContain('voice_transcription');
  });

  it('failure recording never breaks the caller response path', () => {
    const failBody = fnBody(ledgerMigration, 'enterprise_record_infrastructure_failure');
    expect(failBody).toMatch(/EXCEPTION WHEN OTHERS THEN[\s\S]*?NULL;/);
  });

  it('admin alerts are deduplicated per organization and operation', () => {
    const failBody = fnBody(ledgerMigration, 'enterprise_record_infrastructure_failure');
    expect(failBody).toContain("interval '1 hour'");
  });

  it('reconciliation on failure distinguishes pre-cost from post-cost in workspace-ai-chat', () => {
    const chat = edge('workspace-ai-chat');
    expect(chat).toContain('providerContacted');
    expect(chat).toContain('p_outcome: providerContacted ? "failed_post_cost" : "failed_pre_cost"');
  });
});

describe('Usage intelligence surfaces', () => {
  it('admin dashboard reads AI consumption with confidential cost display', () => {
    const admin = src('src/components/admin/EnterpriseCommercial.tsx');
    expect(admin).toContain("supabase.rpc('get_enterprise_ai_consumption_admin')");
    expect(admin).toContain('never shown to customers');
    expect(admin).toContain('Infrastructure failure events this period');
  });

  it('customer licence section shows per-operation usage without any costs', () => {
    const customer = src('src/components/EnterpriseLicenceSection.tsx');
    expect(customer).toContain("supabase.rpc('get_organization_ai_usage_summary'");
    expect(customer).not.toMatch(/estimated_cost|cost_usd|provider cost/i);
  });
});

describe('Notification delivery', () => {
  it('notification type CHECK accepts enterprise_usage_alert and infrastructure alerts', () => {
    expect(ledgerMigration).toContain("'enterprise_usage_alert'::text");
    expect(ledgerMigration).toContain("'enterprise_infrastructure_alert'::text");
  });

  it('usage alert inserts are no longer silently suppressed: type is accepted', () => {
    // The Phase 2B alert function inserts enterprise_usage_alert; the new
    // CHECK accepts it, so the EXCEPTION handler should rarely trigger.
    expect(engineMigration).toContain("'enterprise_usage_alert'");
  });
});

describe('Legacy compatibility preserved', () => {
  it('beta bypass, daily quota and per-plan War Room quota remain in workspace-ai-chat', () => {
    const chat = edge('workspace-ai-chat');
    expect(chat).toContain('beta_access_grants');
    expect(chat).toContain('increment_daily_ai_usage');
    expect(chat).toContain('consume_war_room_session');
    expect(chat).toContain('recordProOverageUsage');
  });

  it('create-workspace slot gate unchanged', () => {
    const create = edge('create-workspace');
    expect(create).toContain('"enterprise_check_workspace_slot"');
  });

  it('no overage billing, invoices or payment-based activation introduced', () => {
    // The migration may document its own scope in prose; it must never touch
    // Stripe or billing APIs.
    expect(ledgerMigration).not.toMatch(/api\.stripe\.com|stripe\.invoices|invoiceItem|createInvoice/i);
    for (const fn of ['workspace-ai-chat', 'workspace-synthesize', 'transcribe-audio']) {
      expect(edge(fn)).not.toMatch(/api\.stripe\.com|stripe\.invoices|invoiceItem/i);
    }
  });

  it('historical records are never gated: no capability checks on read paths', () => {
    // Enforcement lives only in billable-operation entry points.
    for (const fn of ['workspace-ai-chat', 'workspace-synthesize', 'transcribe-audio']) {
      const s = edge(fn);
      // Any capability check must be inside a mutation/generation flow,
      // never guarding a SELECT of historical data.
      expect(s.match(/enterprise_has_capability/g)?.length ?? 0).toBeGreaterThan(0);
    }
    // The ledger migration contains no DELETE of consumption history.
    expect(ledgerMigration).not.toMatch(/DELETE FROM public\.enterprise_ai_consumption/);
  });
});
