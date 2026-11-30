import { useState, useEffect, useCallback } from 'react';
import { KeyRound, RefreshCw, AlertTriangle, ArrowRight, CalendarDays, Gauge } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { CALENDLY_DEMO_URL } from '../lib/demoBooking';

interface EntitlementUsage {
  period_start?: string;
  current_users?: number;
  reserved_seats?: number;
  current_workspaces?: number;
  ai_sessions_used?: number;
}

interface EntitlementSummary {
  status: 'active' | 'grace' | 'none' | 'error';
  in_grace?: boolean;
  licence_type?: string | null;
  support_level?: string | null;
  access_start?: string | null;
  access_end?: string | null;
  grace_period_days?: number | null;
  authorized_users?: number | null;
  max_workspaces?: number | null;
  ai_session_limit?: number | null;
  usage?: EntitlementUsage;
  violations?: Array<{ limit?: string; used?: number; limit_value?: number }>;
}

interface AiUsageSummary {
  error?: string;
  period_start?: string;
  ai_session_limit?: number | null;
  ai_sessions_used?: number | null;
  by_operation?: Record<string, number>;
  outcomes?: Record<string, number>;
}

const AI_OPERATION_LABELS: Record<string, string> = {
  war_room_chat: 'War Room sessions',
  war_room_synthesis: 'Synthesis reports',
  voice_transcription: 'Voice transcriptions',
  live_deliberation: 'Live deliberation steps',
  quick_analysis: 'Quick analyses',
};

const LICENCE_TYPE_LABELS: Record<string, string> = {
  paid_pilot: 'Paid pilot licence',
  full: 'Full enterprise licence',
  expansion: 'Expansion licence',
  demonstration: 'Demonstration environment',
};

const STATUS_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: 'Active', color: '#15803d', bg: 'rgba(22,163,74,0.10)' },
  grace: { label: 'Renewal grace period', color: '#b45309', bg: 'rgba(245,158,11,0.12)' },
  none: { label: 'No enterprise licence', color: '#64748b', bg: 'rgba(100,116,139,0.10)' },
};

const LIMIT_LABELS: Record<string, string> = {
  authorized_users: 'Licensed users',
  max_workspaces: 'Workspaces',
  ai_session_limit: 'AI sessions this month',
};

function pct(used: number | undefined, limit: number | null | undefined): number | null {
  if (limit === null || limit === undefined || limit <= 0 || used === undefined) return null;
  return Math.round((used / limit) * 100);
}

function formatDate(d: string | null | undefined): string {
  if (!d) return '—';
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function EnterpriseLicenceSection({ organizationId }: { organizationId: string }) {
  const [entitlement, setEntitlement] = useState<EntitlementSummary | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [entRes, aiRes] = await Promise.all([
        supabase.rpc('get_organization_entitlement_summary', { p_organization_id: organizationId }),
        supabase.rpc('get_organization_ai_usage_summary', { p_organization_id: organizationId }),
      ]);
      if (entRes.error) throw entRes.error;
      setEntitlement((Array.isArray(entRes.data) ? entRes.data[0] : entRes.data) as EntitlementSummary | null);
      // Non-critical: an error here just hides the per-operation breakdown.
      if (!aiRes.error) setAiUsage((Array.isArray(aiRes.data) ? aiRes.data[0] : aiRes.data) as AiUsageSummary | null);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="mb-6 p-4 flex items-center gap-2" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)', color: 'var(--app-text-secondary)' }}>
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span className="text-sm">Loading licence…</span>
      </div>
    );
  }

  if (loadError || !entitlement) {
    return (
      <div className="mb-6 p-4 flex items-center gap-2" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)', color: 'var(--app-text-secondary)' }}>
        <AlertTriangle className="w-4 h-4 flex-shrink-0" />
        <span className="text-sm">Could not load your licence information. Please refresh to try again.</span>
      </div>
    );
  }

  // Organizations without any licence: show nothing — the section only
  // appears for enterprise customers.
  if (entitlement.status === 'none') return null;

  const style = STATUS_STYLES[entitlement.status] ?? STATUS_STYLES.none;
  const usage = entitlement.usage ?? {};
  const violations = entitlement.violations ?? [];
  const limits: Array<[string, number | null | undefined, number | undefined]> = [
    ['authorized_users', entitlement.authorized_users, (usage.current_users ?? 0) + (usage.reserved_seats ?? 0)],
    ['max_workspaces', entitlement.max_workspaces, usage.current_workspaces],
    ['ai_session_limit', entitlement.ai_session_limit, usage.ai_sessions_used],
  ];

  return (
    <div className="mb-6 p-4" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
      <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2 mb-3" style={{ color: 'var(--app-text-secondary)' }}>
        <KeyRound className="w-4 h-4" />
        Enterprise Licence & Usage
      </h2>

      <div className="flex items-center gap-2 flex-wrap mb-1">
        <span className="text-sm font-bold" style={{ color: 'var(--app-text-primary)' }}>
          {LICENCE_TYPE_LABELS[entitlement.licence_type ?? ''] ?? 'Enterprise licence'}
        </span>
        <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ color: style.color, background: style.bg }}>
          {style.label}
        </span>
      </div>

      <p className="text-xs mb-3" style={{ color: 'var(--app-text-secondary)' }}>
        <CalendarDays className="w-3 h-3 inline mr-1 -mt-0.5" />
        Valid {formatDate(entitlement.access_start)} → {entitlement.access_end ? formatDate(entitlement.access_end) : 'no end date'}
        {entitlement.status === 'grace' && ` · full access continues for ${entitlement.grace_period_days ?? 0} days while renewal completes — new workspaces and invitations are paused`}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {limits.map(([key, limit, used]) => {
          const percent = pct(used, limit);
          const over = percent !== null && percent >= 100;
          return (
            <div key={key} className="p-3" style={{ background: 'var(--app-border-subtle, rgba(0,0,0,0.03))' }}>
              <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--app-text-secondary)' }}>{LIMIT_LABELS[key]}</p>
              {limit === null || limit === undefined ? (
                <p className="text-sm font-bold mt-0.5" style={{ color: 'var(--app-text-primary)' }}>
                  {used ?? 0} used <span className="text-xs font-normal" style={{ color: 'var(--app-text-muted, var(--app-text-secondary))' }}>· no contractual limit</span>
                </p>
              ) : (
                <>
                  <p className="text-sm font-bold mt-0.5" style={{ color: over ? '#dc2626' : 'var(--app-text-primary)' }}>
                    {used ?? 0} / {limit}
                  </p>
                  <div className="w-full h-1.5 rounded-full mt-1.5 overflow-hidden" style={{ background: 'var(--app-border, #e2e8f0)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(percent ?? 0, 100)}%`,
                        background: over ? '#dc2626' : (percent ?? 0) >= 85 ? '#d97706' : (percent ?? 0) >= 70 ? '#f59e0b' : '#16a34a',
                      }}
                    />
                  </div>
                  <p className="text-[11px] mt-1 font-semibold" style={{ color: over ? '#dc2626' : 'var(--app-text-muted, var(--app-text-secondary))' }}>
                    {percent ?? 0}% used{over ? ' · limit reached' : ''}
                  </p>
                </>
              )}
            </div>
          );
        })}
      </div>

      {usage.reserved_seats ? (
        <p className="text-xs mt-2" style={{ color: 'var(--app-text-secondary)' }}>
          {usage.reserved_seats} seat{usage.reserved_seats === 1 ? '' : 's'} reserved by pending invitations.
        </p>
      ) : null}

      {aiUsage && !aiUsage.error && aiUsage.by_operation && Object.keys(aiUsage.by_operation).length > 0 && (
        <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--app-border)' }}>
          <p className="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: 'var(--app-text-secondary)' }}>
            This month's AI activity
          </p>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            {Object.entries(aiUsage.by_operation).map(([op, n]) => `${AI_OPERATION_LABELS[op] ?? op}: ${n}`).join(' · ')}
          </p>
        </div>
      )}

      {violations.length > 0 && (
        <div className="mt-3 p-3 flex items-start gap-2" style={{ background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.25)' }}>
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: '#dc2626' }} />
          <div>
            <p className="text-xs font-bold uppercase tracking-wide" style={{ color: '#dc2626' }}>Contractual limits exceeded</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-secondary)' }}>
              Your usage is above the licensed allowance for {violations.map(v => LIMIT_LABELS[v.limit ?? ''] ?? v.limit).join(', ')}. Existing data is fully preserved.
            </p>
          </div>
        </div>
      )}

      <div className="mt-4 pt-3 flex items-center justify-between gap-3 flex-wrap" style={{ borderTop: '1px solid var(--app-border)' }}>
        <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
          <Gauge className="w-3 h-3 inline mr-1 -mt-0.5" />
          Need more seats, workspaces or AI capacity?
        </p>
        <a
          href={CALENDLY_DEMO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 text-white transition-all hover:opacity-90"
          style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}
        >
          Contact Enterprise Sales
          <ArrowRight className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}
