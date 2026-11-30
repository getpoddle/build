import { useCallback, useEffect, useState } from 'react';
import { Database, Loader2, RefreshCw, Scale, ShieldAlert } from 'lucide-react';
import {
  type RetentionState,
  type RetentionAssessmentRow,
  fetchRetentionState,
  setRetentionPolicy,
  createLegalHold,
  releaseLegalHold,
  assessRetention,
  fetchWorkspaceNames,
  ASSESSMENT_LABELS,
} from '../lib/retentionGovernance';

interface RetentionGovernanceSectionProps {
  organizationId: string;
  isOwner: boolean;
  onOpenWorkspace?: (workspaceId: string) => void;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const ACTIVE_ASSESSMENT = new Set(['requires_dependency_review', 'within_retention', 'not_finalized', 'policy_not_configured', 'legal_hold']);

export default function RetentionGovernanceSection({ organizationId, isOwner, onOpenWorkspace }: RetentionGovernanceSectionProps) {
  const [state, setState] = useState<RetentionState | null>(null);
  const [assessment, setAssessment] = useState<RetentionAssessmentRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [daysInput, setDaysInput] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [showHoldForm, setShowHoldForm] = useState(false);
  const [assessing, setAssessing] = useState(false);
  const [workspaceNames, setWorkspaceNames] = useState<Record<string, string | null>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [nextState, nextAssessment] = await Promise.all([
        fetchRetentionState(organizationId),
        assessRetention(organizationId).catch(() => null),
      ]);
      setState(nextState);
      setAssessment(nextAssessment);
      const active = nextState.policies.find(p => !p.superseded_at);
      setDaysInput(active ? String(active.retention_days) : '');
      if (nextAssessment && nextAssessment.length > 0) {
        try {
          setWorkspaceNames(await fetchWorkspaceNames(nextAssessment.map(r => r.workspace_id)));
        } catch {
          setWorkspaceNames({});
        }
      }
    } catch {
      setLoadError('Could not load retention settings.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<void>) {
    setActing(true);
    setActionError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Action failed. Please try again.');
    } finally {
      setActing(false);
    }
  }

  const activeHolds = state?.holds.filter(h => !h.released_at) ?? [];
  const activePolicy = state?.policies.find(p => !p.superseded_at) ?? null;

  return (
    <div className="mb-6 p-4" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
      <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2 mb-1" style={{ color: 'var(--app-text-secondary)' }}>
        <Database className="w-4 h-4" />
        Data Governance &amp; Retention
      </h2>
      <p className="text-xs mb-3" style={{ color: 'var(--app-text-muted)' }}>
        Defines how long finalized decision data is kept. Owner-only changes; assessment is read-only.
      </p>

      <div className="mb-3 p-3 flex items-start gap-2" style={{ background: 'var(--caution-bg, rgba(245,158,11,0.08))', border: '1px solid var(--caution, #d97706)' }}>
        <ShieldAlert className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--caution, #d97706)' }} />
        <p className="text-xs" style={{ color: 'var(--app-text-primary)' }}>
          Automatic retention deletion is <strong>not yet enabled</strong>. Configuring a policy records intent for
          governance reporting — nothing is deleted automatically. Protected decision records are subject to legal
          hold restrictions; full enforcement of holds and retention deletion is not yet verified.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-3 justify-center" style={{ color: 'var(--app-text-secondary)' }}>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span className="text-xs">Loading retention settings…</span>
        </div>
      ) : loadError || !state ? (
        <p className="text-xs" style={{ color: 'var(--negative)' }}>{loadError ?? 'Retention settings unavailable.'}</p>
      ) : (
        <div className="space-y-4">
          {/* Policy configuration and history */}
          <div>
            <p className="section-label mb-1.5">Retention policy</p>
            {activePolicy ? (
              <p className="text-xs mb-2" style={{ color: 'var(--app-text-primary)' }}>
                Current policy: keep finalized decision data for <strong>{activePolicy.retention_days} days</strong> (set {formatDateTime(activePolicy.recorded_at)}).
              </p>
            ) : (
              <p className="text-xs mb-2" style={{ color: 'var(--app-text-secondary)' }}>No retention policy configured yet.</p>
            )}
            {isOwner && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={36500}
                  value={daysInput}
                  onChange={e => setDaysInput(e.target.value)}
                  placeholder="Days (1–36500)"
                  className="input-modern text-xs"
                  style={{ width: '9rem' }}
                />
                <button
                  type="button"
                  className="btn-secondary text-xs disabled:opacity-50"
                  disabled={acting || !daysInput || Number(daysInput) < 1 || Number(daysInput) > 36500}
                  onClick={() => void run(() => setRetentionPolicy(organizationId, Number(daysInput)))}
                >
                  {acting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Save Policy
                </button>
              </div>
            )}
            {state.policies.length > 1 && (
              <details className="mt-2">
                <summary className="text-xs cursor-pointer" style={{ color: 'var(--app-text-secondary)' }}>Policy history ({state.policies.length})</summary>
                <ul className="mt-1 space-y-1">
                  {state.policies.map(p => (
                    <li key={p.id} className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
                      {p.retention_days} days — set {formatDateTime(p.recorded_at)}{p.superseded_at ? ` · superseded ${formatDateTime(p.superseded_at)}` : ' · current'}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {/* Legal holds */}
          <div>
            <p className="section-label mb-1.5 flex items-center gap-1.5"><Scale className="w-3.5 h-3.5" />Legal holds ({activeHolds.length} active)</p>
            {state.holds.length === 0 ? (
              <p className="text-xs mb-2" style={{ color: 'var(--app-text-secondary)' }}>No legal holds recorded.</p>
            ) : (
              <ul className="space-y-1.5 mb-2">
                {state.holds.map(h => (
                  <li key={h.id} className="flex items-center justify-between gap-2 p-2.5 text-xs" style={{ border: '1px solid var(--app-border)', background: 'var(--app-surface-raised, transparent)' }}>
                    <div className="min-w-0">
                      <p className="truncate" style={{ color: 'var(--app-text-primary)' }}>{h.reason}</p>
                      <p style={{ color: h.released_at ? 'var(--app-text-muted)' : 'var(--caution, #d97706)' }}>
                        {h.released_at ? `Released ${formatDateTime(h.released_at)}` : `Active since ${formatDateTime(h.created_at)}`}
                      </p>
                    </div>
                    {isOwner && !h.released_at && (
                      <button
                        type="button"
                        className="btn-secondary text-xs flex-shrink-0 disabled:opacity-50"
                        disabled={acting}
                        onClick={() => void run(() => releaseLegalHold(organizationId, h.id))}
                      >
                        Release
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {isOwner && !showHoldForm && (
              <button type="button" className="btn-secondary text-xs" onClick={() => setShowHoldForm(true)}>Create Legal Hold…</button>
            )}
            {isOwner && showHoldForm && (
              <div className="space-y-2">
                <textarea
                  value={holdReason}
                  onChange={e => setHoldReason(e.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder="Reason for the hold (required, max 2000 characters)"
                  className="input-modern text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-primary text-xs disabled:opacity-50"
                    disabled={acting || !holdReason.trim()}
                    onClick={() => void run(async () => {
                      await createLegalHold(organizationId, holdReason.trim());
                      setHoldReason('');
                      setShowHoldForm(false);
                    })}
                  >
                    {acting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    Create Hold
                  </button>
                  <button type="button" className="btn-ghost text-xs" onClick={() => { setShowHoldForm(false); setHoldReason(''); }}>Cancel</button>
                </div>
              </div>
            )}
          </div>

          {/* Read-only assessment */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="section-label">Retention assessment (read-only)</p>
              <button type="button" className="btn-ghost text-xs" disabled={assessing || !isOwner} onClick={() => void run(async () => {
                setAssessing(true);
                try { setAssessment(await assessRetention(organizationId)); } finally { setAssessing(false); }
              })}>
                {assessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Re-assess
              </button>
            </div>
            {assessment === null ? (
              <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>Assessment unavailable for this organization.</p>
            ) : assessment.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>No workspaces to assess.</p>
            ) : (
              <ul className="space-y-1">
                {assessment.map(row => {
                  const name = workspaceNames[row.workspace_id];
                  const label = name || 'Workspace name unavailable';
                  return (
                    <li key={row.workspace_id} className="flex items-center justify-between gap-2 text-xs p-2" style={{ border: '1px solid var(--app-border)' }}>
                      {name && onOpenWorkspace ? (
                        <button
                          type="button"
                          className="truncate font-medium underline decoration-dotted underline-offset-2 hover:opacity-80"
                          style={{ color: 'var(--app-text-primary)' }}
                          onClick={() => onOpenWorkspace(row.workspace_id)}
                          title={`Open decision record for ${name}`}
                        >
                          {label}
                        </button>
                      ) : (
                        <span style={{ color: 'var(--app-text-primary)' }} className="truncate">
                          {label}
                          {row.lifecycle_status ? ` · ${row.lifecycle_status.replace(/_/g, ' ')}` : ''}
                        </span>
                      )}
                      <span
                        className="flex-shrink-0 font-medium"
                        style={{ color: ACTIVE_ASSESSMENT.has(row.assessment_status) ? 'var(--app-text-secondary)' : 'var(--positive, #16a34a)' }}
                      >
                        {ASSESSMENT_LABELS[row.assessment_status] ?? row.assessment_status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {actionError && (
        <p className="mt-2 text-xs" role="alert" style={{ color: 'var(--negative)' }}>{actionError}</p>
      )}
    </div>
  );
}
