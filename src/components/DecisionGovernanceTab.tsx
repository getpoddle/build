import { useState, useEffect } from 'react';
import { RefreshCw, ShieldCheck, CheckCircle2, XCircle, AlertCircle, Scale } from 'lucide-react';
import { fetchGovernanceEvaluation, type GovernanceEvaluation } from '../lib/governancePolicy';

interface Props {
  workspaceId: string;
  refreshKey: string;
}

export default function DecisionGovernanceTab({ workspaceId, refreshKey }: Props) {
  const [evaluation, setEvaluation] = useState<GovernanceEvaluation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchGovernanceEvaluation(workspaceId)
      .then(result => { if (!cancelled) setEvaluation(result); })
      .catch(err => { if (!cancelled) setError(err?.message || 'Policy status could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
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

  return (
    <section className="panel p-4 sm:p-6 mb-6 space-y-4">
      <h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="w-4 h-4" />Decision governance</h2>
      <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>
        This decision is governed by {evaluation.applied_policies.length === 1 ? 'one active policy' : `${evaluation.applied_policies.length} active policies`}:
        {' '}{evaluation.applied_policies.map(p => `${p.name} (v${p.version_number})`).join(', ')}.
      </p>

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

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs" style={{ color: 'var(--app-text-secondary)' }}>
        {evaluation.min_independent_approvers > 0 && (
          <p className="flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5" />
            At least {evaluation.min_independent_approvers} independent approvers required
          </p>
        )}
        {evaluation.designated_authorities.length > 0 && (
          <p>Only designated approval authorities may approve</p>
        )}
      </div>

      {!evaluation.all_satisfied && unmet.length > 0 && (
        <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>
          This decision cannot be submitted for approval until the requirements above are satisfied{evaluation.blockers.length > 0 ? ' and the blockers above are resolved' : ''}.
        </p>
      )}
    </section>
  );
}
