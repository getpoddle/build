import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Plus, Pencil, X as XIcon, ShieldCheck, Trash2, History, FileClock } from 'lucide-react';
import { supabase } from '../lib/supabase';

export interface GovernancePolicy {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  applicable_categories: string[];
  financial_threshold: number | null;
  financial_currency: string | null;
  risk_classification: 'low' | 'medium' | 'high' | 'critical' | null;
  min_independent_approvers: number;
  designated_authorities: string[];
  require_accountable_owner: boolean;
  require_supporting_evidence: boolean;
  require_outcome_commitments: boolean;
  require_risk_assessment: boolean;
  version_number: number;
  activated_at: string | null;
}

export interface PolicyDirectoryMember {
  user_id: string;
  label: string;
}

const CATEGORY_OPTIONS = [
  { key: 'strategic', label: 'Strategic' },
  { key: 'operational', label: 'Operational' },
  { key: 'people', label: 'People' },
  { key: 'financial', label: 'Financial' },
  { key: 'product', label: 'Product' },
  { key: 'other', label: 'Other' },
];

const RISK_OPTIONS = [
  { value: '', label: 'Any risk level' },
  { value: 'low', label: 'Low risk and above' },
  { value: 'medium', label: 'Medium risk and above' },
  { value: 'high', label: 'High risk and above' },
  { value: 'critical', label: 'Critical risk only' },
];

interface EditorState {
  id: string | null;
  name: string;
  description: string;
  isActive: boolean;
  categories: string[];
  useThreshold: boolean;
  threshold: string;
  currency: string;
  riskClassification: string;
  minApprovers: number;
  authorities: string[];
  requireOwner: boolean;
  requireEvidence: boolean;
  requireOutcomes: boolean;
  requireRisk: boolean;
}

const emptyEditor: EditorState = {
  id: null,
  name: '',
  description: '',
  isActive: true,
  categories: [],
  useThreshold: false,
  threshold: '',
  currency: 'USD',
  riskClassification: '',
  minApprovers: 0,
  authorities: [],
  requireOwner: false,
  requireEvidence: false,
  requireOutcomes: false,
  requireRisk: false,
};

function toEditor(p: GovernancePolicy): EditorState {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? '',
    isActive: p.is_active,
    categories: p.applicable_categories ?? [],
    useThreshold: p.financial_threshold !== null,
    threshold: p.financial_threshold !== null ? String(p.financial_threshold) : '',
    currency: p.financial_currency ?? 'USD',
    riskClassification: p.risk_classification ?? '',
    minApprovers: p.min_independent_approvers,
    authorities: p.designated_authorities ?? [],
    requireOwner: p.require_accountable_owner,
    requireEvidence: p.require_supporting_evidence,
    requireOutcomes: p.require_outcome_commitments,
    requireRisk: p.require_risk_assessment,
  };
}

interface PolicyVersionRow {
  version_number: number;
  created_by: string | null;
  created_at: string;
}

interface PolicyEvaluationRow {
  id: string;
  workspace_id: string;
  approval_cycle: number | null;
  policy_version_number: number;
  all_satisfied: boolean;
  created_at: string;
  result_blockers: { code: string; message: string }[] | null;
}

interface Props {
  organizationId: string;
  canManage: boolean;
  directory: PolicyDirectoryMember[];
}

const inputStyle = { border: '1px solid var(--app-border)', background: 'var(--app-bg)', color: 'var(--app-text-primary)' };

export default function DecisionPoliciesSection({ organizationId, canManage, directory }: Props) {
  const [policies, setPolicies] = useState<GovernancePolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [historyPolicy, setHistoryPolicy] = useState<GovernancePolicy | null>(null);
  const [historyTab, setHistoryTab] = useState<'versions' | 'audit'>('versions');
  const [versions, setVersions] = useState<PolicyVersionRow[]>([]);
  const [evaluations, setEvaluations] = useState<PolicyEvaluationRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const { data, error } = await supabase
      .from('decision_governance_policies')
      .select('id, name, description, is_active, applicable_categories, financial_threshold, financial_currency, risk_classification, min_independent_approvers, designated_authorities, require_accountable_owner, require_supporting_evidence, require_outcome_commitments, require_risk_assessment, version_number, activated_at')
      .eq('organization_id', organizationId)
      .order('name');
    if (error) {
      setLoadError('Decision policies could not be loaded.');
      setPolicies([]);
    } else {
      setPolicies((data ?? []) as GovernancePolicy[]);
    }
    setLoading(false);
  }, [organizationId]);

  useEffect(() => { void load(); }, [load]);

  const openHistory = useCallback(async (p: GovernancePolicy, tab: 'versions' | 'audit') => {
    setHistoryPolicy(p);
    setHistoryTab(tab);
    setHistoryLoading(true);
    setHistoryError('');
    setVersions([]);
    setEvaluations([]);
    if (tab === 'versions') {
      const { data, error } = await supabase
        .from('decision_governance_policy_versions')
        .select('version_number, created_by, created_at')
        .eq('policy_id', p.id)
        .order('version_number', { ascending: false });
      if (error) setHistoryError('Version history could not be loaded.');
      else setVersions((data ?? []) as PolicyVersionRow[]);
    } else {
      const { data, error } = await supabase
        .from('decision_policy_evaluations')
        .select('id, workspace_id, approval_cycle, policy_version_number, all_satisfied, created_at, result')
        .eq('policy_id', p.id)
        .order('created_at', { ascending: false })
        .limit(25);
      if (error) setHistoryError('Audit history could not be loaded.');
      else {
        const rows = (data ?? []) as Array<PolicyEvaluationRow & { result: { blockers?: { code: string; message: string }[] | null } | null }>;
        setEvaluations(rows.map(r => ({ ...r, result_blockers: r.result?.blockers ?? null })));
      }
    }
    setHistoryLoading(false);
  }, []);

  function openCreate() {
    setActionError('');
    setEditor({ ...emptyEditor });
  }

  function openEdit(p: GovernancePolicy) {
    setActionError('');
    setEditor(toEditor(p));
  }

  async function handleSave() {
    if (!editor || busy) return;
    setBusy(true);
    setActionError('');
    const payload = {
      organization_id: organizationId,
      name: editor.name.trim(),
      description: editor.description.trim() || null,
      is_active: editor.isActive,
      applicable_categories: editor.categories,
      financial_threshold: editor.useThreshold && editor.threshold !== '' ? Number(editor.threshold) : null,
      financial_currency: editor.useThreshold && editor.threshold !== '' ? editor.currency.trim().toUpperCase() : null,
      risk_classification: editor.riskClassification === '' ? null : editor.riskClassification,
      min_independent_approvers: editor.minApprovers,
      designated_authorities: editor.authorities,
      require_accountable_owner: editor.requireOwner,
      require_supporting_evidence: editor.requireEvidence,
      require_outcome_commitments: editor.requireOutcomes,
      require_risk_assessment: editor.requireRisk,
    };
    const result = editor.id
      ? await supabase.from('decision_governance_policies').update(payload).eq('id', editor.id)
      : await supabase.from('decision_governance_policies').insert(payload);
    setBusy(false);
    if (result.error) {
      setActionError(result.error.message);
      return;
    }
    setEditor(null);
    void load();
  }

  async function handleToggleActive(p: GovernancePolicy) {
    setActionError('');
    const { error } = await supabase
      .from('decision_governance_policies')
      .update({ is_active: !p.is_active })
      .eq('id', p.id);
    if (error) setActionError(error.message);
    void load();
  }

  async function handleDelete(policyId: string) {
    setActionError('');
    const { error } = await supabase
      .from('decision_governance_policies')
      .delete()
      .eq('id', policyId);
    if (error) setActionError(error.message);
    setConfirmDelete(null);
    void load();
  }

  const label = 'block text-xs font-semibold mb-1';
  const field = 'w-full text-sm px-3 py-2 rounded-lg';
  const check = 'flex items-start gap-2 text-sm';

  return (
    <div className="mb-6 p-4" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2" style={{ color: 'var(--app-text-secondary)' }}>
          <ShieldCheck className="w-4 h-4" />
          Decision Policies {policies.length > 0 && `(${policies.length})`}
        </h2>
        {canManage && !editor && (
          <button
            onClick={openCreate}
            className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5"
            style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-primary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            New policy
          </button>
        )}
      </div>

      {loadError && <p className="text-xs mb-3" style={{ color: '#dc2626' }}>{loadError}</p>}
      {actionError && <p className="text-xs mb-3" style={{ color: '#dc2626' }}>{actionError}</p>}

      {!editor && loading && (
        <div className="flex items-center gap-2 py-4 justify-center" style={{ color: 'var(--app-text-secondary)' }}>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span className="text-xs">Loading policies...</span>
        </div>
      )}

      {!editor && !loading && policies.length === 0 && (
        <div className="p-4 text-center" style={{ border: '1px dashed var(--app-border)' }}>
          <p className="text-sm font-semibold mb-1" style={{ color: 'var(--app-text-primary)' }}>No decision policies yet</p>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            Define who must approve which decisions, and any prerequisites approvers must satisfy first. With no policies, decisions follow the default approval workflow: one independent owner or admin approval.
          </p>
          {canManage && (
            <button
              onClick={openCreate}
              className="mt-3 text-xs font-bold px-3 py-1.5 text-white"
              style={{ background: 'var(--signal, #2563eb)' }}
            >
              Create the first decision policy
            </button>
          )}
        </div>
      )}

      {!editor && !loading && policies.length > 0 && (
        <div className="space-y-2">
          {policies.map(p => (
            <div key={p.id} className="p-3 space-y-2" style={{ background: 'var(--app-border-subtle, rgba(0,0,0,0.03))' }}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>
                    {p.name}
                    <span className="ml-2 text-xs font-normal" style={{ color: 'var(--app-text-secondary)' }}>v{p.version_number}</span>
                  </p>
                  {p.description && <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-secondary)' }}>{p.description}</p>}
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span
                    className="text-xs font-bold px-2 py-1"
                    style={{
                      color: p.is_active ? '#16a34a' : 'var(--app-text-secondary)',
                      background: p.is_active ? 'rgba(22,163,74,0.1)' : 'var(--app-border-subtle, rgba(0,0,0,0.03))',
                    }}
                  >
                    {p.is_active ? 'Active' : 'Inactive'}
                  </span>
                  <button
                    onClick={() => void openHistory(p, 'versions')}
                    className="p-1.5"
                    title="Version history"
                    aria-label={`Version history for ${p.name}`}
                    style={{ color: historyPolicy?.id === p.id && historyTab === 'versions' ? 'var(--signal, #2563eb)' : 'var(--app-text-secondary)' }}
                  >
                    <History className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => void openHistory(p, 'audit')}
                    className="p-1.5"
                    title="Audit history"
                    aria-label={`Audit history for ${p.name}`}
                    style={{ color: historyPolicy?.id === p.id && historyTab === 'audit' ? 'var(--signal, #2563eb)' : 'var(--app-text-secondary)' }}
                  >
                    <FileClock className="w-3.5 h-3.5" />
                  </button>
                  {canManage && (
                    <>
                      <button onClick={() => openEdit(p)} className="p-1.5" title="Edit policy" style={{ color: 'var(--app-text-secondary)' }}>
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {confirmDelete === p.id ? (
                        <span className="flex items-center gap-1">
                          <button onClick={() => handleDelete(p.id)} className="text-xs font-bold px-2 py-1 text-white" style={{ background: '#dc2626' }}>Confirm</button>
                          <button onClick={() => setConfirmDelete(null)} className="p-1" title="Cancel delete"><XIcon className="w-3.5 h-3.5" style={{ color: 'var(--app-text-secondary)' }} /></button>
                        </span>
                      ) : (
                        <button onClick={() => setConfirmDelete(p.id)} className="p-1.5" title="Delete policy">
                          <Trash2 className="w-3.5 h-3.5" style={{ color: '#dc2626' }} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
              <ul className="text-xs space-y-0.5" style={{ color: 'var(--app-text-secondary)' }}>
                <li>Applies to: {p.applicable_categories.length === 0 ? 'all decision categories' : p.applicable_categories.map(c => CATEGORY_OPTIONS.find(o => o.key === c)?.label ?? c).join(', ')}</li>
                {p.financial_threshold !== null && <li>Financial threshold: {p.financial_threshold} {p.financial_currency} or above</li>}
                {p.risk_classification && <li>Risk classification: {RISK_OPTIONS.find(o => o.value === p.risk_classification)?.label ?? p.risk_classification}</li>}
                {p.min_independent_approvers > 0 && <li>Requires at least {p.min_independent_approvers} independent approvers</li>}
                {p.designated_authorities.length > 0 && <li>Designated approval authorities: {p.designated_authorities.map(a => directory.find(d => d.user_id === a)?.label ?? 'Member').join(', ')}</li>}
                {p.require_accountable_owner && <li>Accountable owner required</li>}
                {p.require_supporting_evidence && <li>Supporting evidence required</li>}
                {p.require_outcome_commitments && <li>Outcome commitments required</li>}
                {p.require_risk_assessment && <li>Risk assessment required</li>}
              </ul>
              {canManage && (
                <button
                  onClick={() => handleToggleActive(p)}
                  className="text-xs font-bold px-3 py-1.5"
                  style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-primary)' }}
                >
                  {p.is_active ? 'Deactivate' : 'Activate'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {historyPolicy && (
        <div className="mt-3 p-3 space-y-2" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>
              {historyPolicy.name} — history
            </p>
            <button onClick={() => setHistoryPolicy(null)} className="p-1" title="Close history" aria-label="Close history">
              <XIcon className="w-3.5 h-3.5" style={{ color: 'var(--app-text-secondary)' }} />
            </button>
          </div>
          <div className="flex gap-1.5">
            {(['versions', 'audit'] as const).map(tab => (
              <button
                key={tab}
                onClick={() => void openHistory(historyPolicy, tab)}
                className="text-xs font-bold px-2.5 py-1"
                style={{
                  border: `1px solid ${historyTab === tab ? 'var(--signal, #2563eb)' : 'var(--app-border)'}`,
                  color: historyTab === tab ? 'var(--signal, #2563eb)' : 'var(--app-text-secondary)',
                }}
              >
                {tab === 'versions' ? 'Version history' : 'Audit history'}
              </button>
            ))}
          </div>
          {historyLoading && (
            <div className="flex items-center gap-2 py-2" style={{ color: 'var(--app-text-secondary)' }}>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span className="text-xs">Loading…</span>
            </div>
          )}
          {historyError && <p className="text-xs" style={{ color: '#dc2626' }}>{historyError}</p>}
          {!historyLoading && !historyError && historyTab === 'versions' && (
            versions.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>No recorded versions yet.</p>
            ) : (
              <ul className="text-xs space-y-1">
                {versions.map(v => (
                  <li key={v.version_number} className="flex flex-wrap gap-x-3" style={{ color: 'var(--app-text-secondary)' }}>
                    <span className="font-semibold" style={{ color: 'var(--app-text-primary)' }}>v{v.version_number}</span>
                    <span>{v.version_number === historyPolicy.version_number ? 'current version' : 'superseded'}</span>
                    <span>saved {new Date(v.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </li>
                ))}
              </ul>
            )
          )}
          {!historyLoading && !historyError && historyTab === 'audit' && (
            evaluations.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>No evaluations recorded yet. Evaluations are recorded when a governed decision is submitted or approved.</p>
            ) : (
              <ul className="text-xs space-y-1.5">
                {evaluations.map(e => (
                  <li key={e.id} className="p-2" style={{ border: '1px solid var(--app-border)' }}>
                    <p className="font-semibold" style={{ color: e.all_satisfied ? '#16a34a' : '#d97706' }}>
                      {e.all_satisfied ? 'Requirements met' : 'Requirements not met'}
                      {' '}· v{e.policy_version_number}
                    </p>
                    <p style={{ color: 'var(--app-text-secondary)' }}>
                      {e.approval_cycle === null ? 'Preview evaluation' : `Approval cycle ${e.approval_cycle}`}
                      {' '}· {new Date(e.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                    {(e.result_blockers ?? []).length > 0 && (
                      <ul className="mt-1 space-y-0.5" style={{ color: 'var(--negative, #dc2626)' }}>
                        {e.result_blockers!.map((b, i) => <li key={`${b.code}-${i}`}>{b.message}</li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )
          )}
        </div>
      )}

      {editor && (
        <div className="space-y-3">
          <div>
            <label className={label}>Policy name (required)</label>
            <input className={field} style={inputStyle} value={editor.name} onChange={e => setEditor({ ...editor, name: e.target.value })} placeholder="e.g. Large financial commitments" />
          </div>
          <div>
            <label className={label}>Description</label>
            <input className={field} style={inputStyle} value={editor.description} onChange={e => setEditor({ ...editor, description: e.target.value })} placeholder="What this policy governs" />
          </div>
          <div>
            <span className={label}>Applies to decision categories</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map(c => {
                const checked = editor.categories.includes(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setEditor({ ...editor, categories: checked ? editor.categories.filter(k => k !== c.key) : [...editor.categories, c.key] })}
                    className="text-xs font-semibold px-2.5 py-1.5"
                    style={{
                      border: checked ? '1px solid var(--signal, #2563eb)' : '1px solid var(--app-border)',
                      background: checked ? 'var(--signal-bg, rgba(37,99,235,0.1))' : 'var(--app-bg)',
                      color: 'var(--app-text-primary)',
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--app-text-secondary)' }}>Leave all unselected to apply to every category.</p>
          </div>
          <div className="flex items-center gap-2">
            <input id="policy-active" type="checkbox" checked={editor.isActive} onChange={e => setEditor({ ...editor, isActive: e.target.checked })} />
            <label htmlFor="policy-active" className={check}>Policy is active</label>
          </div>
          <div className="flex items-center gap-2">
            <input id="policy-threshold" type="checkbox" checked={editor.useThreshold} onChange={e => setEditor({ ...editor, useThreshold: e.target.checked })} />
            <label htmlFor="policy-threshold" className={check}>Apply only above a financial threshold</label>
          </div>
          {editor.useThreshold && (
            <div className="flex gap-2">
              <div className="flex-1">
                <label className={label}>Threshold amount</label>
                <input className={field} style={inputStyle} type="number" min="0" step="any" value={editor.threshold} onChange={e => setEditor({ ...editor, threshold: e.target.value })} />
              </div>
              <div className="w-28">
                <label className={label}>Currency</label>
                <input className={field} style={inputStyle} value={editor.currency} maxLength={3} onChange={e => setEditor({ ...editor, currency: e.target.value.toUpperCase() })} />
              </div>
            </div>
          )}
          <div>
            <label className={label}>Risk classification (optional)</label>
            <select className={field} style={inputStyle} value={editor.riskClassification} onChange={e => setEditor({ ...editor, riskClassification: e.target.value })}>
              {RISK_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>Minimum independent approvers</label>
            <input className={field} style={inputStyle} type="number" min="0" max="30" value={editor.minApprovers} onChange={e => setEditor({ ...editor, minApprovers: Math.max(0, Number(e.target.value) || 0) })} />
          </div>
          <div>
            <label className={label}>Designated approval authorities (optional)</label>
            {directory.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>Any workspace owner or admin may approve.</p>
            ) : (
              <div className="space-y-1">
                {directory.map(d => {
                  const checked = editor.authorities.includes(d.user_id);
                  return (
                    <label key={d.user_id} className={check}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setEditor({ ...editor, authorities: checked ? editor.authorities.filter(id => id !== d.user_id) : [...editor.authorities, d.user_id] })}
                      />
                      {d.label}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <span className={label}>Mandatory requirements</span>
            <label className={check}><input type="checkbox" checked={editor.requireOwner} onChange={e => setEditor({ ...editor, requireOwner: e.target.checked })} /> Accountable owner must be assigned</label>
            <label className={check}><input type="checkbox" checked={editor.requireEvidence} onChange={e => setEditor({ ...editor, requireEvidence: e.target.checked })} /> Supporting evidence must be attached</label>
            <label className={check}><input type="checkbox" checked={editor.requireOutcomes} onChange={e => setEditor({ ...editor, requireOutcomes: e.target.checked })} /> Outcome commitments must be recorded</label>
            <label className={check}><input type="checkbox" checked={editor.requireRisk} onChange={e => setEditor({ ...editor, requireRisk: e.target.checked })} /> Risk assessment must be completed</label>
          </div>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            Saving a material change creates a new immutable policy version. Approval cycles already in progress stay bound to the version they started under.
          </p>
          {actionError && <p className="text-xs" style={{ color: '#dc2626' }}>{actionError}</p>}
          <div className="flex gap-2">
            <button
              onClick={handleSave}
              disabled={busy || !editor.name.trim()}
              className="text-sm font-semibold px-4 py-2 text-white disabled:opacity-50"
              style={{ background: 'var(--signal, #2563eb)' }}
            >
              {busy ? 'Saving…' : editor.id ? 'Save new version' : 'Create policy'}
            </button>
            <button
              onClick={() => { setEditor(null); setActionError(''); }}
              disabled={busy}
              className="text-sm font-semibold px-4 py-2"
              style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-secondary)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
