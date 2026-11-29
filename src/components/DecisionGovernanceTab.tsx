import { useState, useEffect } from 'react';
import { RefreshCw, ShieldCheck, CheckCircle2, XCircle, AlertCircle, Scale, Clock, Landmark, FileText, Target } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fetchGovernanceEvaluation, type GovernanceEvaluation } from '../lib/governancePolicy';

interface Props {
  workspaceId: string;
  refreshKey: string;
}

interface LifecycleLite {
  status: 'draft' | 'under_review' | 'approved' | 'rejected';
  approval_cycle: number;
  submitted_at: string | null;
}

interface ApproverRowLite {
  approver_user_id: string;
  outcome: string;
  approver_name: string | null;
  decided_at: string | null;
}

function formatEvaluatedAt(value: string | null | undefined): string {
  if (!value) return '';
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function DecisionGovernanceTab({ workspaceId, refreshKey }: Props) {
  const [evaluation, setEvaluation] = useState<GovernanceEvaluation | null>(null);
  const [lifecycle, setLifecycle] = useState<LifecycleLite | null>(null);
  const [decisionName, setDecisionName] = useState('');
  const [decisionDescription, setDecisionDescription] = useState('');
  const [approvers, setApprovers] = useState<ApproverRowLite[]>([]);
  const [ownerSignedOff, setOwnerSignedOff] = useState<boolean | null>(null);
  const [signoffName, setSignoffName] = useState<string | null>(null);
  const [evidenceCounts, setEvidenceCounts] = useState<{ total: number; verified: number; not_verified: number; pending: number } | null>(null);
  const [outcomeCounts, setOutcomeCounts] = useState<{ metrics: number; primary: number; reviews: number; latest: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([
      fetchGovernanceEvaluation(workspaceId),
      supabase.from('decision_lifecycles').select('status, approval_cycle, submitted_at').eq('workspace_id', workspaceId).maybeSingle(),
      supabase.from('workspaces').select('name, description').eq('id', workspaceId).maybeSingle(),
      supabase.from('decision_multi_approvals').select('approver_user_id, outcome, approver_name, decided_at').eq('workspace_id', workspaceId),
      supabase.from('decision_owner_signoffs').select('recorded_by').eq('workspace_id', workspaceId).maybeSingle(),
    ])
      .then(([result, lcRes, wsRes, apRes, soRes]) => {
        if (cancelled) return;
        setEvaluation(result);
        const lc = (lcRes.data as LifecycleLite | null) ?? null;
        setLifecycle(lc);
        setDecisionName((wsRes.data as { name: string } | null)?.name ?? '');
        setDecisionDescription((wsRes.data as { description: string | null } | null)?.description ?? '');
        if (lc) {
          const all = (apRes.data ?? []) as Array<ApproverRowLite & { approval_cycle: number }>;
          setApprovers(all.filter(r => r.approval_cycle === lc.approval_cycle));
        } else setApprovers([]);
        setOwnerSignedOff(!!soRes.data);
        const by = (soRes.data as { recorded_by: string } | null)?.recorded_by;
        if (by) {
          (async () => {
            try {
              const p = await supabase.from('profiles').select('full_name, first_name, last_name, username').eq('id', by).maybeSingle();
              if (!cancelled) setSignoffName(p.data ? [p.data.full_name, p.data.first_name, p.data.username].find(Boolean) ?? null : null);
            } catch { /* name lookup is best-effort */ }
          })();
        }
      })
      .catch(err => { if (!cancelled) setError(err?.message || 'Policy status could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [workspaceId, refreshKey]);

  // Approval-cycle evaluation: once a decision is submitted, its requirements
  // come from the immutable policy versions bound to that cycle, not from
  // whatever is active today.
  useEffect(() => {
    if (loading || error) return;
    const cycle = lifecycle?.approval_cycle ?? 0;
    if (!lifecycle || lifecycle.status === 'draft' || cycle === 0) return;
    let cancelled = false;
    fetchGovernanceEvaluation(workspaceId, { approvalCycle: cycle, bound: true })
      .then(result => { if (!cancelled && result) setEvaluation(result); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [loading, error, lifecycle, workspaceId]);

  // Evidence and outcome summaries (counts only; detail lives in their tabs).
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.from('decision_claims').select('verification_status').eq('workspace_id', workspaceId),
      supabase.from('decision_outcome_metrics').select('id, is_primary').eq('workspace_id', workspaceId),
      supabase.from('decision_outcome_reviews').select('id').eq('workspace_id', workspaceId),
      supabase.from('decision_outcome_measurements').select('measured_at').eq('workspace_id', workspaceId).order('measured_at', { ascending: false }).limit(1),
    ])
      .then(([claims, metrics, reviews, measurements]) => {
        if (cancelled) return;
        if (!claims.error) {
          const rows = claims.data ?? [];
          const by = (s: string) => rows.filter(r => r.verification_status === s).length;
          setEvidenceCounts({ total: rows.length, verified: by('verified'), not_verified: by('not_verified'), pending: by('pending') });
        }
        if (!metrics.error && !reviews.error && !measurements.error) {
          setOutcomeCounts({
            metrics: metrics.data?.length ?? 0,
            primary: metrics.data?.filter(m => m.is_primary).length ?? 0,
            reviews: reviews.data?.length ?? 0,
            latest: measurements.data?.[0]?.measured_at ?? null,
          });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [workspaceId, refreshKey]);

  if (loading) {
    return (
      <div className="panel p-4 mb-6 flex items-center gap-2" style={{ color: 'var(--app-text-secondary)' }}>
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span className="text-sm">Loading governance status…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel p-4 mb-6 flex items-center gap-2" role="alert">
        <AlertCircle className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--negative)' }} />
        <span className="text-sm">{error}</span>
      </div>
    );
  }

  if (!evaluation || !evaluation.policies_apply) {
    return (
      <section className="panel p-4 sm:p-6 mb-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="w-4 h-4" />Decision governance</h2>
        <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>
          {evaluation?.reason_code === 'PERSONAL_WORKSPACE'
            ? 'This decision belongs to a personal workspace, so organization decision policies do not apply.'
            : 'No active decision policy applies to this decision. The default approval workflow governs it.'}
        </p>
      </section>
    );
  }

  const unmet = evaluation.requirements.filter(r => !r.satisfied);
  const isBound = evaluation.evaluation_mode === 'bound';

  const authorizationState = lifecycle
    ? ownerSignedOff ? 'Owner signed-off — alternative authorization pathway recorded for this version.'
      : lifecycle.status === 'approved' ? 'Approved by independent approval.'
      : lifecycle.status === 'under_review' ? 'Submitted for independent approval — in progress.'
      : lifecycle.status === 'rejected' ? 'Rejected — may be reopened by authorized owners.'
      : 'Draft — not yet submitted for authorization.'
    : 'Authorization status unavailable.';

  return (
    <section className="panel p-4 sm:p-6 mb-6 space-y-4">
      <h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="w-4 h-4" />Decision governance</h2>
      {decisionName && (
        <div className="rounded-lg border p-3" style={{ borderColor: 'var(--app-border)' }}>
          <h3 className="text-sm font-semibold">Decision summary</h3>
          <p className="text-sm mt-1" style={{ color: 'var(--app-text-secondary)' }}>{decisionDescription ? decisionDescription.slice(0, 400) : 'No context recorded.'}</p>
        </div>
      )}
      <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>
        {isBound
          ? `This submitted decision is governed by the policy versions bound to its approval cycle${evaluation.applied_policies.length === 1 ? '' : ` (${evaluation.applied_policies.length} policies)`}: `
          : `This decision is governed by ${evaluation.applied_policies.length === 1 ? 'one active policy' : `${evaluation.applied_policies.length} active policies`}: `}
        {evaluation.applied_policies.map(p => `${p.name} (v${p.version_number})`).join(', ')}.
      </p>
      {isBound && (
        <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
          Later changes to these policies do not affect this approval cycle. A new submission evaluates the currently active policies.
        </p>
      )}
      {evaluation.evaluated_at && (
        <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--app-text-secondary)' }}>
          <Clock className="w-3.5 h-3.5" />
          Last evaluated {formatEvaluatedAt(evaluation.evaluated_at)}
        </p>
      )}

      {evaluation.blockers.length > 0 && (
        <div className="space-y-2">
          {evaluation.blockers.map(b => (
            <div key={b.code} className="flex items-start gap-2 p-3 rounded-lg" style={{ background: 'var(--negative-bg, rgba(220,38,38,0.06))', border: '1px solid var(--negative, #dc2626)' }}>
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: 'var(--negative, #dc2626)' }} />
              <p className="text-sm" style={{ color: 'var(--negative, #dc2626)' }}>{b.message}</p>
            </div>
          ))}
        </div>
      )}

      {evaluation.requirements.length > 0 ? (
        <div className="space-y-1.5">
          {evaluation.requirements.map(r => (
            <div key={r.code} className="flex items-start gap-2 p-3 rounded-lg" style={{ border: `1px solid ${r.satisfied ? '#16a34a' : '#d97706'}` }}>
              {r.satisfied
                ? <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: '#16a34a' }} />
                : <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: '#d97706' }} />}
              <div className="min-w-0">
                <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>
                  {r.label} — {r.satisfied ? 'satisfied' : 'not satisfied'}
                </p>
                {!r.satisfied && <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-secondary)' }}>{r.explanation}</p>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>This policy set adds no mandatory requirements beyond independent approval.</p>
      )}

      <div className="space-y-1.5">
        <h3 className="text-sm font-semibold">Authorization status</h3>
        <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>{authorizationState}</p>
        {ownerSignedOff && (
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            Owner sign-off is an alternative authorization pathway, recorded separately from independent approval{signoffName ? ` by ${signoffName}` : ''}. It is not a stage that follows approval.
          </p>
        )}
        <h3 className="text-sm font-semibold pt-2">Approver statuses</h3>
        {approvers.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>No approver records for the current approval cycle.</p>
        ) : (
          <ul className="space-y-1">
            {approvers.map((a, i) => (
              <li key={`${a.approver_user_id}-${i}`} className="flex items-start gap-1.5 text-sm">
                {a.outcome === 'approved' ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: '#16a34a' }} /> : a.outcome === 'rejected' ? <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: 'var(--negative, #dc2626)' }} /> : <Clock className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: '#d97706' }} />}
                <span>{a.approver_name || 'Workspace approver'} — {a.outcome === 'pending' ? 'pending' : a.outcome.replace(/_/g, ' ')}{a.decided_at ? ` · ${new Date(a.decided_at).toLocaleDateString()}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs" style={{ color: 'var(--app-text-secondary)' }}>
        {evaluation.min_independent_approvers > 0 && (
          <p className="flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5" />
            At least {evaluation.min_independent_approvers} independent approvers required
          </p>
        )}
        {evaluation.designated_authorities.length > 0 && (
          <p>Every designated approval authority must take part in the approval</p>
        )}
        {evaluation.require_institutional_authority && (
          <p className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--app-text-primary)' }}>
            <Landmark className="w-3.5 h-3.5" />
            Institutional authority required: every approver must hold a valid delegation of authority
            {evaluation.financial_total != null && evaluation.financial_currency
              ? ` covering ${evaluation.financial_total} ${evaluation.financial_currency}`
              : ''}
            . Expired or revoked authority cannot approve.
          </p>
        )}
      </div>

      {!evaluation.all_satisfied && unmet.length > 0 && (
        <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>
          This decision cannot be submitted for approval until the requirements above are satisfied{evaluation.blockers.length > 0 ? ' and the blockers above are resolved' : ''}.
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border p-3" style={{ borderColor: 'var(--app-border)' }}>
          <h3 className="text-sm font-semibold flex items-center gap-1.5"><FileText className="w-4 h-4" />Evidence summary</h3>
          {evidenceCounts
            ? <p className="text-sm mt-1" style={{ color: 'var(--app-text-secondary)' }}>{evidenceCounts.total} claim{evidenceCounts.total === 1 ? '' : 's'}: {evidenceCounts.verified} verified · {evidenceCounts.not_verified} not verified · {evidenceCounts.pending} pending.</p>
            : <p className="text-sm mt-1" style={{ color: 'var(--app-text-secondary)' }}>Evidence summary unavailable.</p>}
        </div>
        <div className="rounded-lg border p-3" style={{ borderColor: 'var(--app-border)' }}>
          <h3 className="text-sm font-semibold flex items-center gap-1.5"><Target className="w-4 h-4" />Outcome summary</h3>
          {outcomeCounts
            ? <p className="text-sm mt-1" style={{ color: 'var(--app-text-secondary)' }}>{outcomeCounts.metrics} metric{outcomeCounts.metrics === 1 ? '' : 's'} ({outcomeCounts.primary} primary) · {outcomeCounts.reviews} post-implementation review{outcomeCounts.reviews === 1 ? '' : 's'} · latest measurement {outcomeCounts.latest ? new Date(outcomeCounts.latest).toLocaleDateString() : 'none recorded'}.</p>
            : <p className="text-sm mt-1" style={{ color: 'var(--app-text-secondary)' }}>Outcome summary unavailable.</p>}
        </div>
      </div>
    </section>
  );
}
