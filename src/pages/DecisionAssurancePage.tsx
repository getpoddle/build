import { useMemo, useState } from 'react';
import {
  ShieldCheck, Search, RefreshCw, ExternalLink, Inbox,
} from 'lucide-react';
import { useAssuranceDataset } from '../hooks/useAssurance';
import {
  ASSURANCE_STATUS_LABELS,
  FINDING_CATEGORY_LABELS,
  type AssuranceFinding,
  type AssuranceStatus,
  type FindingCategory,
} from '../lib/assurance';
import FeatureGuide from '../components/FeatureGuide';
const muted = { color: 'var(--app-text-secondary)' };
const panel = 'panel p-4 sm:p-6';
const control = 'w-full rounded-lg border px-3 py-2 text-sm';
const surface = { background: 'var(--app-bg)', color: 'var(--app-text-primary)', borderColor: 'var(--app-border)' };

const STATUS_STYLES: Record<AssuranceStatus, { bg: string; fg: string }> = {
  outstanding_prerequisite: { bg: 'rgba(37,99,235,0.08)', fg: '#1d4ed8' },
  pending_authorization: { bg: 'rgba(13,148,136,0.08)', fg: '#0f766e' },
  authorization_blocker: { bg: 'rgba(217,119,6,0.1)', fg: '#b45309' },
  overdue_obligation: { bg: 'rgba(220,38,38,0.08)', fg: '#b91c1c' },
  confirmed_exception: { bg: 'rgba(220,38,38,0.08)', fg: '#b91c1c' },
  evaluation_unavailable: { bg: 'rgba(100,116,139,0.1)', fg: '#475569' },
};

export default function DecisionAssurancePage({ onNavigate }: { onNavigate: (page: string, id?: string) => void }) {
  const { dataset: data, loading, error } = useAssuranceDataset();

  const [search, setSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const findings = data?.findings ?? [];

  const owners = useMemo(
    () => [...new Set(findings.map(f => f.accountableOwnerName).filter((v): v is string => !!v))].sort(),
    [findings],
  );
  const categories = useMemo(
    () => [...new Set(findings.map(f => f.category))].sort(),
    [findings],
  );

  const filtered = findings.filter(f =>
    (!search ||
      f.decisionName.toLowerCase().includes(search.toLowerCase()) ||
      f.description.toLowerCase().includes(search.toLowerCase())) &&
    (!ownerFilter || f.accountableOwnerName === ownerFilter) &&
    (!categoryFilter || f.category === categoryFilter),
  );

  const byStatus = (status: AssuranceStatus) => findings.filter(f => f.status === status).length;
  const byCategory = new Map<FindingCategory, number>();
  for (const f of findings) byCategory.set(f.category, (byCategory.get(f.category) ?? 0) + 1);

  const blockers = byStatus('authorization_blocker');
  const overdue = byStatus('overdue_obligation');
  const exceptions = byStatus('confirmed_exception');

  if (loading) {
    return <div className={panel}><p className="text-sm" style={muted}>Loading assurance findings…</p></div>;
  }

  if (error) {
    return (
      <div className={panel}>
        <h1 className="text-xl font-semibold mb-2">Decision Assurance</h1>
        <p role="alert" className="text-sm text-red-600 mb-3">Assurance findings could not be loaded: {error.message}</p>
        <button className="btn-secondary" onClick={() => window.location.reload()}><RefreshCw className="w-4 h-4 inline mr-1" />Retry</button>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Decision Assurance</h1>
        <p className="text-sm" style={muted}>
          Deterministic oversight findings for decisions in organizations you own or administer. Every finding is
          calculated from recorded data and the Decision Policy Engine — none can be dismissed, and none are
          invented. Drafts and decisions awaiting approvers are reported as prerequisites, not violations.
        </p>
        <div className="mt-2 max-w-2xl"><FeatureGuide guideId="decision-assurance" /></div>
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {([
          ['Decisions monitored', data?.decisions.length ?? 0],
          ['Open findings', findings.length],
          ['Authorization blockers', blockers],
          ['Overdue obligations', overdue],
          ['Confirmed exceptions', exceptions],
        ] as const).map(([label, value]) => (
          <div key={label} className="border rounded-xl p-4" style={{ borderColor: 'var(--app-border)' }}>
            <div className="text-2xl font-semibold">{value}</div>
            <div className="text-xs" style={muted}>{label}</div>
          </div>
        ))}
      </section>

      {findings.length > 0 && (
        <section className="border rounded-xl p-4" style={{ borderColor: 'var(--app-border)' }}>
          <h2 className="text-sm font-semibold mb-2">Findings by category</h2>
          <div className="flex flex-wrap gap-2">
            {[...byCategory.entries()].map(([cat, count]) => (
              <span key={cat} className="text-xs rounded-full px-3 py-1 border" style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)', borderColor: 'var(--app-border)' }}>
                {FINDING_CATEGORY_LABELS[cat]}: {count}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="grid sm:grid-cols-3 gap-3">
        <label className="block sm:col-span-1">
          <span className="text-xs" style={muted}>Search</span>
          <span className="relative block">
            <Search className="w-4 h-4 absolute left-3 top-2.5" style={muted} />
            <input className={`${control} pl-9`} style={surface} placeholder="Search decisions or findings" value={search} onChange={e => setSearch(e.target.value)} />
          </span>
        </label>
        <label className="block">
          <span className="text-xs" style={muted}>Accountable owner</span>
          <select className={control} style={surface} value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)}>
            <option value="">All owners</option>
            {owners.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-xs" style={muted}>Category</span>
          <select className={control} style={surface} value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
            <option value="">All categories</option>
            {categories.map(c => <option key={c} value={c}>{FINDING_CATEGORY_LABELS[c]}</option>)}
          </select>
        </label>
      </section>

      {filtered.length === 0 ? (
        <section className="border rounded-xl p-8 text-center" style={{ borderColor: 'var(--app-border)' }}>
          {findings.length === 0 ? (
            <>
              <ShieldCheck className="w-10 h-10 mx-auto mb-3 text-teal-600" />
              <p className="font-medium">No open findings</p>
              <p className="text-sm mt-1" style={muted}>
                Every monitored decision satisfies its applicable policy requirements, has no outstanding blockers,
                and has no overdue outcome obligations.
              </p>
            </>
          ) : (
            <>
              <Inbox className="w-10 h-10 mx-auto mb-3" style={muted} />
              <p className="font-medium">No findings match the current filters</p>
              <p className="text-sm mt-1" style={muted}>Adjust the search, owner or category filters.</p>
            </>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          {filtered.map(f => <FindingCard key={f.id} finding={f} onNavigate={onNavigate} />)}
        </section>
      )}
    </div>
  );
}

function FindingCard({ finding, onNavigate }: { finding: AssuranceFinding; onNavigate: (page: string, id?: string) => void }) {
  const style = STATUS_STYLES[finding.status];
  return (
    <article className="border rounded-xl p-4 sm:p-5 space-y-2" style={{ borderColor: 'var(--app-border)' }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium rounded-full px-2.5 py-1" style={{ background: style.bg, color: style.fg }}>
          {ASSURANCE_STATUS_LABELS[finding.status]}
        </span>
        <span className="text-xs" style={muted}>{FINDING_CATEGORY_LABELS[finding.category]}</span>
        {finding.organizationName && <span className="text-xs" style={muted}>· {finding.organizationName}</span>}
      </div>
      <h3 className="font-semibold break-words">{finding.decisionName}</h3>
      <p className="text-sm break-words">{finding.description}</p>
      {finding.policyRef && (
        <p className="text-xs" style={muted}>Policy: {finding.policyRef}{finding.evaluationMode ? ` · ${finding.evaluationMode === 'bound' ? 'cycle-bound' : 'current'} evaluation` : ''}</p>
      )}
      <p className="text-xs" style={muted}>Source: {finding.supportingSource}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-xs" style={muted}>
          {finding.accountableOwnerName ? `Owner: ${finding.accountableOwnerName} · ` : ''}
          Detected {new Date(finding.detectedAt).toLocaleString()}
        </p>
        <button
          className="text-sm font-medium inline-flex items-center gap-1 hover:underline"
          style={{ color: '#0d9488' }}
          onClick={() => onNavigate('decision-record', finding.decisionId)}
        >
          Open Decision Record <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>
      <p className="text-sm border-t pt-2" style={{ borderColor: 'var(--app-border)' }}>
        <span className="font-medium">Recommended action: </span>
        <span style={muted}>{finding.recommendedAction}</span>
      </p>
    </article>
  );
}
