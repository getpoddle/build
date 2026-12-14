import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import FeatureGuide from '../components/FeatureGuide';
import { useAuth } from '../contexts/AuthContext';
import { useUserWorkspaces } from '../hooks/useWorkspaceAccess';
import { useAssuranceDataset } from '../hooks/useAssurance';
import { parseOutcomeMetrics, assessMetricAgainstMeasurement, groupExposureByCurrency, type VersionedMetric } from '../lib/assuranceLogic';
import { FLAGS } from '../lib/featureFlags';
import CrossWorkspacePatternCard from '../components/CrossWorkspacePatternCard';
import { PatternPanel } from './GovernanceDashboardPage';
import type { Pattern } from './GovernanceDashboardPage';

type Tab = 'overview' | 'insights' | 'patterns' | 'outcomes';

const TAB_IDS: Tab[] = ['overview', 'insights', 'patterns', 'outcomes'];

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'insights', label: 'Decision Insights' },
  { id: 'patterns', label: 'Pattern Intelligence' },
  { id: 'outcomes', label: 'Outcome Intelligence' },
];

interface OutcomeRow {
  workspace_id: string;
  status: string;
  review_date: string | null;
  plan_objective: string | null;
  metrics: { id: string; name: string; target_date: string | null; is_primary: boolean }[];
  latest_measurement_at: string | null;
  reviews: number;
}

const surface = { background: 'var(--app-surface)', borderColor: 'var(--app-border)', color: 'var(--app-text-primary)' };
const muted = { color: 'var(--app-text-secondary)' };

export default function IntelligencePage({ onNavigate, initialTab }: { onNavigate: (page: string, id?: string) => void; initialTab?: string }) {
  const { user } = useAuth();
  const { workspaces, loading: workspaceLoading, error: workspaceError } = useUserWorkspaces();
  const [outcomeSearch, setOutcomeSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [tab, setTab] = useState<Tab>(() => (TAB_IDS.includes(initialTab as Tab) ? (initialTab as Tab) : 'overview'));
  const [days, setDays] = useState('all');

  // Organizational surfaces: same authorized org list as the Governance Dashboard.
  const orgs = useQuery({
    queryKey: ['user', user?.id, 'governance-organizations'],
    enabled: !!user,
    queryFn: async () => {
      const m = await supabase.from('organization_members').select('organization_id, role').eq('user_id', user!.id).in('role', ['owner', 'admin']);
      if (m.error) throw m.error;
      const ids = (m.data ?? []).map(r => r.organization_id);
      if (!ids.length) return [];
      const o = await supabase.from('organizations').select('id,name').in('id', ids).order('name');
      if (o.error) throw o.error;
      return o.data ?? [];
    },
  });
  const orgId = orgs.data?.[0]?.id ?? null;

  // Verified assurance summary (Phase 5) — same shared calculation as the
  // Decision Assurance page, shown only to organization owners/admins.
  const assurance = useAssuranceDataset();
  const assuranceFindings = assurance.dataset?.findings ?? [];
  const assuranceBlockers = assuranceFindings.filter(f => f.status === 'authorization_blocker').length;
  const assuranceOverdue = assuranceFindings.filter(f => f.status === 'overdue_obligation').length;

  const patterns = useQuery({
    queryKey: ['user', user?.id, 'organization-patterns', orgId, days],
    enabled: !!user && !!orgId,
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const from = days === 'all' ? null : new Date(Date.now() - Number(days) * 86400000).toISOString();
      const { data, error } = await supabase.rpc('get_organization_pattern_intelligence', { p_organization_id: orgId, p_from: from, p_to: null });
      if (error) throw error;
      if (!data || typeof data !== 'object') throw new Error('Invalid pattern response');
      return data as unknown as Pattern;
    },
  });

  // Personal Outcome Intelligence: per-workspace outcome commitments the user
  // is authorized to read, with latest measurement recency. Decision-level
  // detail lives on each Decision Record (no org-wide aggregate is invented).
  const outcomes = useQuery({
    queryKey: ['user', user?.id, 'intelligence-outcomes', workspaces.map(w => w.id).join(',')],
    enabled: !!user && !workspaceLoading && !workspaceError,
    queryFn: async () => {
      const ids = workspaces.map(w => w.id);
      if (!ids.length) return [] as OutcomeRow[];
      const [plans, metrics, measurements, reviews, lifecycles] = await Promise.all([
        supabase.from('decision_outcome_plans').select('workspace_id, objective, review_date').in('workspace_id', ids),
        supabase.from('decision_outcome_metrics').select('id, workspace_id, name, target_date, is_primary').in('workspace_id', ids),
        supabase.from('decision_outcome_measurements').select('workspace_id, measured_at').in('workspace_id', ids).order('measured_at', { ascending: false }),
        supabase.from('decision_outcome_reviews').select('workspace_id').in('workspace_id', ids),
        supabase.from('decision_lifecycles').select('workspace_id, status').in('workspace_id', ids),
      ]);
      for (const r of [plans, metrics, measurements, reviews, lifecycles]) if (r.error) throw r.error;
      const statusByWs = new Map<string, string>((lifecycles.data ?? []).map((l: { workspace_id: string; status: string }) => [l.workspace_id, l.status]));
      const reviewCount = new Map<string, number>();
      for (const r of reviews.data ?? []) reviewCount.set(r.workspace_id, (reviewCount.get(r.workspace_id) ?? 0) + 1);
      const lastMeasurement = new Map<string, string>();
      for (const m of measurements.data ?? []) if (!lastMeasurement.has(m.workspace_id)) lastMeasurement.set(m.workspace_id, m.measured_at);
      return workspaces
        .filter(w => plans.data?.some(p => p.workspace_id === w.id) || metrics.data?.some(m => m.workspace_id === w.id))
        .map((w): OutcomeRow => {
          const wsMetrics = (metrics.data ?? []).filter(m => m.workspace_id === w.id);
          return {
            workspace_id: w.id,
            status: statusByWs.get(w.id) ?? 'not_recorded',
            review_date: plans.data?.find(p => p.workspace_id === w.id)?.review_date ?? null,
            plan_objective: plans.data?.find(p => p.workspace_id === w.id)?.objective ?? null,
            metrics: wsMetrics.map(m => ({ id: m.id, name: m.name, target_date: m.target_date, is_primary: m.is_primary })),
            latest_measurement_at: lastMeasurement.get(w.id) ?? null,
            reviews: reviewCount.get(w.id) ?? 0,
          };
        });
    },
  });

  const outcomeRows = outcomes.data ?? [];
  const today = new Date();
  const localDate = [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');
  const reviewDue = (row: OutcomeRow) => row.status === 'approved' && !!row.review_date && row.review_date < localDate && row.reviews === 0;
  const outcomeVisible = outcomeRows.filter(row => {
    const name = workspaces.find(w => w.id === row.workspace_id)?.name ?? '';
    return (outcomeFilter === 'all' || (outcomeFilter === 'due' && reviewDue(row)) || (outcomeFilter === 'unmeasured' && !row.latest_measurement_at) || (outcomeFilter === 'reviewed' && row.reviews > 0)) &&
      [name, row.plan_objective ?? '', ...row.metrics.map(m => m.name)].join(' ').toLowerCase().includes(outcomeSearch.trim().toLowerCase());
  }).sort((a,b) => Number(reviewDue(b))-Number(reviewDue(a)) || (a.review_date ?? '9999').localeCompare(b.review_date ?? '9999'));

  const performance = useQuery({
    queryKey: ['user', user?.id, 'outcome-performance', workspaces.map(w => w.id).sort()],
    enabled: !!user && !workspaceLoading && !workspaceError && tab === 'outcomes',
    queryFn: async () => {
      const result: { workspaceId: string; metric: VersionedMetric; actual: number | null; measuredAt: string | null; history: { measuredAt: string; actual: number | null; assessment: ReturnType<typeof assessMetricAgainstMeasurement> }[]; assessment: ReturnType<typeof assessMetricAgainstMeasurement> }[] = [];
      // Retrieve version-bound measurement histories with deterministic pagination.
      for (const w of workspaces) {
        const lifecycle = await supabase.from('decision_lifecycles').select('status,current_version_id').eq('workspace_id',w.id).maybeSingle();
        if (lifecycle.error) throw lifecycle.error;
        const l = lifecycle.data;
        if (!l?.current_version_id || !['approved','owner_signed_off'].includes(l.status)) continue;
        const version = await supabase.from('decision_versions').select('content').eq('workspace_id',w.id).eq('id',l.current_version_id).single();
        if (version.error) throw version.error;
        for (const metric of parseOutcomeMetrics(version.data.content)) {
          const history: typeof result[number]['history'] = [];
          for(let offset=0;;offset+=100){
            const page=await supabase.from('decision_outcome_measurements').select('actual_value,actual_text,milestone_completed,measured_at').eq('workspace_id',w.id).eq('version_id',l.current_version_id).filter('metric_snapshot->>metric_id','eq',metric.metric_id).order('measured_at',{ascending:false}).order('recorded_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+99);
            if(page.error) throw page.error;
            for(const m of page.data ?? []) history.push({measuredAt:m.measured_at,actual:m.actual_value,assessment:assessMetricAgainstMeasurement(metric,m)});
            if((page.data?.length ?? 0)<100) break;
          }
          const latest=history[0];
          result.push({workspaceId:w.id,metric,actual:latest?.actual ?? null,measuredAt:latest?.measuredAt ?? null,history,assessment:latest?.assessment ?? assessMetricAgainstMeasurement(metric,undefined)});
        }
      }
      return result;
    },
  });
  const integrity=useQuery({
    queryKey:['user',user?.id,'outcome-version-integrity',workspaces.map(w=>w.id).sort()],
    enabled:!!user && tab==='outcomes' && !workspaceLoading && !workspaceError,
    queryFn:async()=>{
      const rows:{workspaceId:string;versionId:string|null;state:'matched'|'mismatch'|'unavailable'}[]=[];
      for(const w of workspaces){
        const l=await supabase.from('decision_lifecycles').select('status,current_version_id,bound_content_hash').eq('workspace_id',w.id).maybeSingle();
        if(l.error)throw l.error;
        if(!l.data || !['approved','owner_signed_off'].includes(l.data.status))continue;
        const id=l.data.current_version_id;
        if(!id){rows.push({workspaceId:w.id,versionId:null,state:'unavailable'});continue;}
        const v=await supabase.from('decision_versions').select('content_hash').eq('workspace_id',w.id).eq('id',id).maybeSingle();
        if(v.error)throw v.error;
        const bound=l.data.bound_content_hash,stored=v.data?.content_hash;
        rows.push({workspaceId:w.id,versionId:id,state:!bound||!stored?'unavailable':bound===stored?'matched':'mismatch'});
      }
      return rows;
    }
  });
  const [learningSearch,setLearningSearch]=useState('');
  const learning=useQuery({
    queryKey:['user',user?.id,'outcome-learning',workspaces.map(w=>w.id).sort()],
    enabled:!!user && tab==='outcomes' && !workspaceLoading && !workspaceError,
    queryFn:async()=>{
      const rows: {id:string;workspace_id:string;version_id:string;reviewed_at:string;overall_assessment:string;assumptions_validated:string|null;assumptions_invalidated:string|null;lessons_learned:string|null;unexpected_outcomes:string|null;corrective_actions:string|null}[]=[];
      for(const w of workspaces){
        for(let offset=0;;offset+=100){
          const q=await supabase.from('decision_outcome_reviews').select('id,workspace_id,version_id,reviewed_at,overall_assessment,assumptions_validated,assumptions_invalidated,lessons_learned,unexpected_outcomes,corrective_actions').eq('workspace_id',w.id).order('reviewed_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+99);
          if(q.error)throw q.error;
          rows.push(...(q.data??[]));
          if((q.data?.length??0)<100)break;
        }
      }
      return rows.sort((a,b)=>b.reviewed_at.localeCompare(a.reviewed_at)||b.id.localeCompare(a.id));
    }
  });
  const learningRows=learning.data??[];
  const learningFields=['assumptions_validated','assumptions_invalidated','lessons_learned','unexpected_outcomes','corrective_actions'] as const;
  const learningLabels={assumptions_validated:'Assumptions reported as validated',assumptions_invalidated:'Assumptions reported as invalidated',lessons_learned:'Lessons learned',unexpected_outcomes:'Unexpected outcomes',corrective_actions:'Corrective actions'};
  const learningVisible=learningRows.filter(r=>[workspaces.find(w=>w.id===r.workspace_id)?.name??'',...learningFields.map(k=>r[k]??'')].join(' ').toLowerCase().includes(learningSearch.trim().toLowerCase()));
  const financial = useQuery({
    queryKey: ['user',user?.id,'outcome-financial-commitments',workspaces.map(w=>w.id).sort()],
    enabled: !!user && tab==='outcomes' && !workspaceLoading && !workspaceError,
    queryFn: async () => {
      const rows: {workspaceId:string;amount:string;currency:string}[]=[];
      const statuses=new Map<string,string>();
      for(const w of workspaces){
        const l=await supabase.from('decision_lifecycles').select('status').eq('workspace_id',w.id).maybeSingle();
        if(l.error) throw l.error;
        statuses.set(w.id,l.data?.status ?? 'not_recorded');
        for(let offset=0;;offset+=100){
          const q=await supabase.from('decision_financial_commitments').select('id,amount,currency').eq('workspace_id',w.id).order('id').range(offset,offset+99);
          if(q.error) throw q.error;
          for(const c of q.data ?? []) if(c.amount!=null && c.currency && statuses.get(w.id)!=='not_recorded') rows.push({workspaceId:w.id,amount:String(c.amount),currency:c.currency});
          if((q.data?.length ?? 0)<100) break;
        }
      }
      return groupExposureByCurrency(rows,statuses);
    }
  });
  const assessed = performance.data ?? [];
  const monetary=assessed.flatMap(m=>{const metric=m.metric as VersionedMetric & {category?:string;baseline_value?:number|null};const currency=metric.unit?.trim().toUpperCase()??'';if(metric.category!=='financial'||!['USD','EUR','GBP','NGN','CAD','AUD','CHF','JPY','ZAR','INR','SEK','NOK','DKK','PLN','SGD','AED','BRL','MXN','CNY','HKD','NZD','KES','GHS'].includes(currency))return [];const baseline=metric.baseline_value;const actual=m.actual;const change=baseline!=null&&actual!=null&&Number.isFinite(Number(baseline))&&Number.isFinite(Number(actual))?Number(actual)-Number(baseline):null;return [{workspaceId:m.workspaceId,metricId:metric.metric_id,name:metric.name,currency,baseline:baseline??null,target:metric.target_value??null,actual,change,measuredAt:m.measuredAt}];});
  function downloadOutcomeCsv(){
    if(!performance.isSuccess)return;
    const cell=(value:unknown)=>{let v=String(value??'');if(/^[\s\u0000-\u001f]*[=+@-]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';};
    const rows:unknown[][]=[['Decision ID','Decision','Metric ID','Metric','Unit','Target type','Target','Minimum','Maximum','Actual','Measured at','Assessment'],...assessed.map(m=>[m.workspaceId,workspaces.find(w=>w.id===m.workspaceId)?.name,m.metric.metric_id,m.metric.name,m.metric.unit,m.metric.measurement_type,m.metric.target_value,m.metric.target_min,m.metric.target_max,m.actual,m.measuredAt,m.assessment.assessment])];
    const url=URL.createObjectURL(new Blob(['\uFEFF',rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='poddle-outcome-performance.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function downloadOutcomeReport(){if(!performance.isSuccess||!financial.isSuccess||!learning.isSuccess||!integrity.isSuccess||!outcomes.isSuccess)return;const report={schemaVersion:1,generatedAt:new Date().toISOString(),scope:'Accessible workspaces; reported measurements and reviews, not independently verified',decisions:outcomes.data,performance:performance.data,financialCommitments:financial.data,monetaryMetrics:monetary,reviews:learning.data,integrity:integrity.data};const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='poddle-outcome-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

  const met = assessed.filter(m=>m.assessment.assessment==='met').length;
  const missed = assessed.filter(m=>m.assessment.assessment==='below').length;
  const comparable=assessed.filter(m=>m.history.length>1 && m.history[0].measuredAt!==m.history[m.history.length-1].measuredAt && ['met','below'].includes(m.history[0].assessment.assessment) && ['met','below'].includes(m.history[m.history.length-1].assessment.assessment));
  const improved=comparable.filter(m=>m.history[0].assessment.assessment==='met' && m.history[m.history.length-1].assessment.assessment==='below').length;
  const deteriorated=comparable.filter(m=>m.history[0].assessment.assessment==='below' && m.history[m.history.length-1].assessment.assessment==='met').length;
  const tabButton = (t: Tab, label: string) => (
    <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
      className="rounded-lg border px-4 py-2 text-sm"
      style={{ ...surface, borderColor: tab === t ? 'var(--signal)' : surface.borderColor, fontWeight: tab === t ? 700 : 400, color: tab === t ? 'var(--signal)' : surface.color }}>
      {label}
    </button>
  );

  return (
    <main className="min-h-screen p-4 sm:p-8 pb-28" style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}>
      <div className="max-w-7xl mx-auto space-y-5">
        <header>
          <p className="text-xs uppercase tracking-widest" style={muted}>Decision intelligence</p>
          <h1 className="text-3xl font-bold mt-2">Intelligence</h1>
          <p className="mt-2" style={muted}>Personal decision patterns, organizational analysis, and outcome commitments — built only from recorded data.</p>
          <div className="mt-2 max-w-2xl"><FeatureGuide guideId="decision-insights" /></div>
        </header>

        <div className="flex flex-wrap gap-2" aria-label="Intelligence sections">
          {TABS.map(t => tabButton(t.id, t.label))}
        </div>

        {tab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-xl border p-5" style={surface}>
              <h2 className="font-semibold text-lg">Your decision patterns</h2>
              <p className="text-xs mt-1" style={muted}>Personal analysis derived from your own workspaces. You control benchmark participation.</p>
              <div className="mt-4"><CrossWorkspacePatternCard userId={user?.id ?? ''} /></div>
            </section>
            <section className="rounded-xl border p-5" style={surface}>
              <h2 className="font-semibold text-lg">Organizational pattern analysis</h2>
              {orgs.isPending && <p className="mt-3 text-sm" style={muted}>Loading organizations…</p>}
              {orgs.isError && <p role="alert" className="mt-3 text-sm">Unable to load organizations.</p>}
              {!orgs.isPending && !orgs.isError && !orgId && (
                <p className="mt-3 text-sm" style={muted}>Organization-wide analysis is available to organization owners and administrators.</p>
              )}
              {orgId && (patterns.isPending ? <p className="mt-3 text-sm" style={muted}>Loading organizational analysis…</p>
                : patterns.isError ? <p role="alert" className="mt-3 text-sm">Organizational analysis is unavailable. <button className="underline" onClick={() => void patterns.refetch()}>Retry</button></p>
                : patterns.data && (
                  <div className="mt-3 space-y-2 text-sm">
                    <p>Synthesis coverage: <strong>{patterns.data.coverage.coverage_rate !== null ? `${patterns.data.coverage.coverage_rate}%` : 'Not available'}</strong> across {patterns.data.coverage.synthesized_decisions} decisions.</p>
                    <p>Risk signals: <strong>{patterns.data.risk_intelligence.total_signals}</strong> · Blind spots: <strong>{patterns.data.blind_spot_intelligence.total_blind_spots}</strong></p>
                    <p>Consensus confidence: <strong>{patterns.data.consensus_intelligence.average_confidence !== null ? `${patterns.data.consensus_intelligence.average_confidence}%` : 'Not available'}</strong> · Recorded conflicts: <strong>{patterns.data.agent_alignment.total_conflicts}</strong></p>
                    <button className="btn-secondary mt-2" onClick={() => setTab('patterns')}>View full pattern analysis</button>
                  </div>
                ))}
            </section>
            <section className="rounded-xl border p-5" style={surface}>
              <h2 className="font-semibold text-lg">Outcome commitments</h2>
              {(workspaceLoading || (!workspaceError && outcomes.isPending)) && <p className="mt-3 text-sm" style={muted}>Loading outcome commitments…</p>}
              {(workspaceError || outcomes.isError) && <p role="alert" className="mt-3 text-sm">Outcome commitments are unavailable. <button className="underline" onClick={() => void outcomes.refetch()}>Retry</button></p>}
              {outcomes.data && <p className="mt-3 text-sm">{outcomes.data.length === 0 ? 'No outcome commitments recorded in your workspaces yet.' : `${outcomes.data.length} decision${outcomes.data.length === 1 ? '' : 's'} with recorded outcome commitments.`}
                {outcomes.data.length > 0 && <button className="btn-secondary mt-2 block" onClick={() => setTab('outcomes')}>View outcome overview</button>}</p>}
            </section>
            {FLAGS.decisionAssurance && (assurance.dataset?.decisions.length ?? 0) > 0 && (
              <section className="rounded-xl border p-5" style={surface}>
                <h2 className="font-semibold text-lg">Governance assurance</h2>
                <p className="text-xs mt-1" style={muted}>Deterministic oversight findings for decisions in organizations you own or administer.</p>
                {assurance.loading && <p className="mt-3 text-sm" style={muted}>Loading assurance summary…</p>}
                {assurance.error && <p role="alert" className="mt-3 text-sm">Assurance summary is unavailable.</p>}
                {!assurance.loading && !assurance.error && (
                  <div className="mt-3 space-y-2 text-sm">
                    <p><strong>{assuranceFindings.length}</strong> open finding{assuranceFindings.length === 1 ? '' : 's'} across {assurance.dataset?.decisions.length ?? 0} monitored decisions.</p>
                    <p>{assuranceBlockers} authorization blocker{assuranceBlockers === 1 ? '' : 's'} · {assuranceOverdue} overdue outcome review{assuranceOverdue === 1 ? '' : 's'}</p>
                    <button className="btn-secondary mt-2" onClick={() => onNavigate('decision-assurance')}>Open Decision Assurance</button>
                  </div>
                )}
              </section>
            )}
            <section className="rounded-xl border p-5" style={surface}>
              <h2 className="font-semibold text-lg">About this data</h2>
              <ul className="mt-3 space-y-2 text-sm" style={muted}>
                <li>Patterns are computed from recorded War Room syntheses and AI assessments — not verified outcomes.</li>
                <li>Outcome commitments are planned targets; actual measurements are user-reported and not independently verified.</li>
                <li>Organizational analysis is restricted to your authorized organizations; personal analysis stays private to you.</li>
              </ul>
            </section>
          </div>
        )}

        {tab === 'insights' && (
          <section className="rounded-xl border p-5" style={surface}>
            <h2 className="font-semibold text-lg">Your decision insights</h2>
            <p className="text-xs mt-1" style={muted}>Derived from your own workspaces. You control benchmark participation from the workspace list.</p>
            <div className="mt-4"><CrossWorkspacePatternCard userId={user?.id ?? ''} /></div>
          </section>
        )}

        {tab === 'patterns' && (
          <>
            {orgs.isPending && <p style={muted}>Loading organizations…</p>}
            {orgs.isError && <p role="alert">Unable to load organizations.</p>}
            {!orgs.isPending && !orgs.isError && !orgId && (
              <section className="rounded-xl border p-5" style={surface}>
                <h2 className="font-semibold text-lg">Organizational pattern intelligence</h2>
                <p className="mt-3 text-sm" style={muted}>Organization-wide pattern analysis is available to organization owners and administrators via the Governance Dashboard. Personal patterns are on the Decision Insights tab.</p>
              </section>
            )}
            {orgId && patterns.isPending && <p style={muted}>Loading pattern intelligence…</p>}
            {orgId && patterns.isError && <section className="rounded-xl border p-5" style={surface}><p role="alert">Unable to retrieve pattern analytics. Access may have changed.</p><button className="underline mt-2" onClick={() => void patterns.refetch()}>Retry</button></section>}
            {orgId && patterns.data && (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm">Registration period
                    <select className="block mt-1 rounded-lg border px-3 py-2 text-sm" style={surface} value={days} onChange={e => setDays(e.target.value)}>
                      <option value="all">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option>
                    </select>
                  </label>
                  <button className="rounded-lg border px-3 py-2 text-sm" style={surface} disabled={patterns.isFetching} onClick={() => void patterns.refetch()}>{patterns.isFetching ? 'Refreshing…' : 'Refresh patterns'}</button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <PatternPanel orgId={orgId} days={days} userId={user?.id ?? ''} quality={{ assessed_decisions: 0, average_health: null, average_alignment: null, average_financial_score: null, average_operational_score: null }} />
                </div>
              </>
            )}
          </>
        )}

        {tab === 'outcomes' && (
          <section className="space-y-4">
            <div className="rounded-xl border p-5" style={surface}>
              <h2 className="font-semibold text-lg">Outcome Intelligence overview</h2><button className="btn-secondary mt-2" disabled={!performance.isSuccess||!financial.isSuccess||!learning.isSuccess||!integrity.isSuccess||!outcomes.isSuccess} onClick={downloadOutcomeReport}>Download outcome report (JSON)</button><button className="btn-secondary mt-2 ml-2" disabled={!performance.isSuccess} onClick={downloadOutcomeCsv}>Download performance CSV</button><button className="btn-secondary mt-2 ml-2 print:hidden" onClick={()=>window.print()}>Print / Save PDF</button>
              <p className="text-xs mt-1" style={muted}>Available outcome commitments, review dates and measurement recency across your authorized workspaces. Performance is assessed against the current authorized decision version. Record-level measurement entry remains on each Decision Record.</p>
            </div>
            {outcomes.isPending && <p style={muted}>Loading outcome commitments…</p>}
            {outcomes.isError && <div className="rounded-xl border p-5" style={surface}><p role="alert">Outcome commitments are unavailable. <button className="underline" onClick={() => void outcomes.refetch()}>Retry</button></p></div>}
            {outcomes.data && outcomes.data.length === 0 && (
              <div className="rounded-xl border p-5" style={surface}><p className="text-sm" style={muted}>No outcome commitments recorded yet. Outcome commitments are defined on a decision record's Outcomes tab while the decision is still a draft: name the success metrics, set targets and schedule the post-implementation review. Authorized decisions then appear here with their review dates and measurement history.</p></div>
            )}
            {performance.isPending && !workspaceError && <p style={muted}>Loading authorized metric performance…</p>}
            {performance.isError && <p role="alert">Performance unavailable. <button className="underline" onClick={()=>void performance.refetch()}>Retry</button></p>}
            {performance.isSuccess && !workspaceError && <div className="rounded-xl border p-5 space-y-3" style={surface}><h3 className="font-semibold">Authorized target performance</h3><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Targets met',met],['Targets not met',missed],['Unmeasured',assessed.filter(m=>m.assessment.assessment==='unmeasured').length],['Requires review',assessed.filter(m=>m.assessment.assessment==='review').length]].map(([label,count])=><div key={label}><p className="text-xs" style={muted}>{label}</p><p className="text-2xl font-bold">{count}</p></div>)}</div><p className="text-sm">{met+missed ? Math.round(100*met/(met+missed))+'% of '+(met+missed)+' deterministically assessed metrics meet their target.' : 'No deterministically assessed metrics yet.'}</p><p className="text-xs" style={muted}>Metric-level results, not decision success or causal impact. Measurements are reported, not independently verified. Missing and qualitative results are excluded from the achievement denominator.</p></div>}
            {performance.isSuccess && <section className="rounded-xl border p-5 space-y-3" style={surface}><h3 className="font-semibold">Outcome trends</h3><p className="text-xs" style={muted}>First versus latest recorded assessment within the same authorized metric version. Only metrics with distinct measurement dates and comparable assessments are counted.</p><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Comparable metrics',comparable.length],['Moved to target met',improved],['Moved to target not met',deteriorated],['Unchanged assessment',comparable.length-improved-deteriorated]].map(([label,count])=><div key={label}><p className="text-xs" style={muted}>{label}</p><p className="text-2xl font-bold">{count}</p></div>)}</div>{!comparable.length && <p className="text-sm" style={muted}>More comparable measurements are needed to establish trends.</p>}</section>}
            {integrity.isError && <p role="alert">Version binding checks unavailable. <button className="underline" onClick={()=>void integrity.refetch()}>Retry</button></p>}
            {integrity.isSuccess && <section className="rounded-xl border p-5 space-y-3" style={surface}><h3 className="font-semibold">Decision version integrity</h3><p className="text-xs" style={muted}>Compares stored approval binding hashes with stored current version hashes for authorized decisions. This is a consistency check, not independent content rehashing or proof of immutability.</p><div className="grid grid-cols-3 gap-3">{[['Matched','matched'],['Mismatch','mismatch'],['Unavailable','unavailable']].map(([label,state])=><div key={state}><p className="text-xs" style={muted}>{label}</p><p className="text-2xl font-bold">{integrity.data.filter(r=>r.state===state).length}</p></div>)}</div>{integrity.data.filter(r=>r.state!=='matched').map(r=><div key={r.workspaceId} className="border rounded-lg p-3 flex flex-wrap justify-between gap-2" style={surface}><span>{workspaces.find(w=>w.id===r.workspaceId)?.name??'Decision'} · {r.state==='mismatch'?'Binding mismatch':'Binding unavailable'}</span><button className="underline" onClick={()=>onNavigate('decision-record',r.workspaceId)}>Inspect record</button></div>)}</section>}
            {learning.isError && <p role="alert">Institutional review history unavailable. <button className="underline" onClick={()=>void learning.refetch()}>Retry</button></p>}
            {learning.isSuccess && <section className="rounded-xl border p-5 space-y-4" style={surface}><h3 className="font-semibold">Assumption validation & institutional learning</h3><p className="text-xs" style={muted}>Human-reported findings from version-linked post-implementation reviews, including historical versions. Counts represent reviews containing a finding, not individual assumptions or independently verified facts.</p><div className="grid grid-cols-2 lg:grid-cols-3 gap-3">{learningFields.map(k=><div key={k} className="border rounded-lg p-3" style={surface}><p className="text-xs" style={muted}>{learningLabels[k]}</p><p className="text-2xl font-bold">{learningRows.filter(r=>r[k]?.trim()).length}</p></div>)}</div><input aria-label="Search institutional learning" placeholder="Search lessons, assumptions or decisions" className="w-full rounded-lg border p-3" style={surface} value={learningSearch} onChange={e=>setLearningSearch(e.target.value)}/><p className="text-xs" role="status" style={muted}>{learningVisible.length} of {learningRows.length} reviews</p><div className="max-h-[36rem] overflow-auto space-y-3">{learningVisible.map(r=><details key={r.id} className="border rounded-lg p-3" style={surface}><summary className="cursor-pointer font-medium">{workspaces.find(w=>w.id===r.workspace_id)?.name??'Decision'} · {new Date(r.reviewed_at).toLocaleDateString()}</summary><p className="text-xs mt-2 break-all" style={muted}>Version {r.version_id} · {r.overall_assessment.replace(/_/g,' ')}</p>{learningFields.map(k=>r[k]?.trim()&&<div key={k} className="mt-3 text-sm"><strong>{learningLabels[k]}</strong><p className="whitespace-pre-wrap break-words">{r[k]}</p></div>)}<button className="btn-secondary mt-3" onClick={()=>onNavigate('decision-record',r.workspace_id)}>Open source decision</button></details>)}</div>{!learningVisible.length&&<p className="text-sm" style={muted}>No matching reviews recorded.</p>}</section>}
            {performance.isSuccess && <section className="rounded-xl border p-5 space-y-3" style={surface}><h3 className="font-semibold">Reported financial outcomes</h3><p className="text-xs" style={muted}>Monetary financial metrics from authorized versions, shown separately to avoid double counting. Baseline change is not attributable benefit or ROI. ROI requires separately recorded actual costs and attributable benefits.</p>{monetary.length===0?<p style={muted}>No eligible currency-denominated financial metrics.</p>:<div className="overflow-auto"><table className="w-full text-sm text-left"><thead><tr>{['Decision / metric','Currency','Baseline','Target','Actual','Change'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{monetary.map(m=><tr key={m.workspaceId+':'+m.metricId} className="border-t"><td className="p-2">{workspaces.find(w=>w.id===m.workspaceId)?.name} · {m.name}</td><td>{m.currency}</td>{[m.baseline,m.target,m.actual,m.change].map((v,i)=><td key={i} className="p-2">{v==null?'—':Number(v).toLocaleString()}</td>)}</tr>)}</tbody></table></div>}</section>}
            {financial.isError && <p role="alert">Financial commitments unavailable. <button className="underline" onClick={()=>void financial.refetch()}>Retry</button></p>}
            {financial.isSuccess && <section className="rounded-xl border p-5 space-y-3" style={surface}><h3 className="font-semibold">Financial commitment exposure</h3><p className="text-xs" style={muted}>Recorded commitments by currency and lifecycle status. These are not realized benefits, cash flows or ROI. Records without a lifecycle status are excluded.</p>{!financial.data.length && <p style={muted}>No eligible financial commitments recorded.</p>}{financial.data.map(c=><div key={c.currency} className="border rounded-lg p-3" style={surface}><strong>{c.currency}</strong><div className="grid sm:grid-cols-3 gap-3 mt-2">{[['Authorized',c.authorizedAmount],['Pending / other',c.pendingAmount],['Rejected',c.blockedAmount]].map(([label,amount])=><div key={label}><p className="text-xs" style={muted}>{label}</p><p className="font-semibold">{Number(amount).toLocaleString(undefined,{maximumFractionDigits:2})}</p></div>)}</div></div>)}</section>}
            {outcomes.isSuccess && !workspaceError && <><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                ['Tracked decisions', outcomeRows.length],
                ['With measurements', outcomeRows.filter(r => r.latest_measurement_at).length],
                ['Overdue first reviews', outcomeRows.filter(reviewDue).length],
                ['Reviewed decisions', outcomeRows.filter(r => r.reviews > 0).length],
              ].map(([label, count]) => <div key={label} className="rounded-xl border p-4" style={surface}><p className="text-xs" style={muted}>{label}</p><p className="text-2xl font-bold mt-1">{count}</p></div>)}
            </div><div className="flex flex-wrap gap-3"><input aria-label="Search outcomes" placeholder="Search decisions, objectives or metrics" className="rounded-lg border p-3 flex-1 min-w-0" style={surface} value={outcomeSearch} onChange={e=>setOutcomeSearch(e.target.value)}/><select aria-label="Filter outcomes" className="rounded-lg border p-3" style={surface} value={outcomeFilter} onChange={e=>setOutcomeFilter(e.target.value)}><option value="all">All commitments</option><option value="due">Overdue first review</option><option value="unmeasured">No measurements</option><option value="reviewed">Reviewed</option></select><button className="btn-secondary" disabled={outcomes.isFetching} onClick={()=>{void outcomes.refetch();void performance.refetch();void financial.refetch();void learning.refetch();void integrity.refetch();}}>Refresh</button></div><p role="status" className="text-xs" style={muted}>Showing {outcomeVisible.length} of {outcomeRows.length} tracked decisions. Overdue counts cover approved decisions with a past review date and no recorded review.</p></>}
            {outcomes.isSuccess && !workspaceError && outcomeVisible.map(row => (
              <article key={row.workspace_id} className="rounded-xl border p-5 space-y-2" style={surface}>
                <div className="flex flex-wrap justify-between gap-2">
                  <button className="font-semibold text-left break-words underline-offset-2 hover:underline" onClick={() => onNavigate('decision-record', row.workspace_id)}>
                    {workspaces.find(w => w.id === row.workspace_id)?.name || 'Decision'}
                  </button>
                  <span className="text-xs px-2 py-1 rounded-full capitalize" style={{ background: 'var(--signal-bg)', color: 'var(--signal)' }}>{row.status.replace(/_/g, ' ')}</span>
                </div>
                {row.plan_objective && <p className="text-sm break-words">{row.plan_objective}</p>}
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs" style={muted}>
                  <span>Review date: {row.review_date ?? 'Not scheduled'}{reviewDue(row) ? ' · Overdue first review' : ''}</span>
                  <span>Success metrics: {row.metrics.length}</span>
                  <span>Latest measurement: {row.latest_measurement_at ? new Date(row.latest_measurement_at).toLocaleDateString() : 'None recorded'}</span>
                  <span>Post-implementation reviews: {row.reviews}</span>
                </div>
                {row.metrics.length > 0 && (
                  <ul className="text-xs space-y-1" style={muted}>
                    {row.metrics.map(m => (
                      <li key={m.id}>{m.is_primary ? 'Primary · ' : ''}{m.name}{m.target_date ? ` · target ${m.target_date}` : ''}</li>
                    ))}
                  </ul>
                )}
                {performance.isSuccess && assessed.filter(m=>m.workspaceId===row.workspace_id).map(m=><div key={m.metric.metric_id} className="border rounded-lg p-3 text-sm" style={surface}><strong>{m.metric.name}</strong><p style={muted}>Target: {m.metric.measurement_type==='target_range' ? (m.metric.target_min ?? '—')+' – '+(m.metric.target_max ?? '—') : m.metric.target_value ?? 'See success criteria'} {m.metric.unit ?? ''} · Actual: {m.actual ?? 'No numeric result'} {m.actual!==null ? m.metric.unit ?? '' : ''}</p><p>{m.assessment.assessment==='met'?'Met':m.assessment.assessment==='below'?'Not met':m.assessment.assessment==='unmeasured'?'Unmeasured':'Requires review'} · {m.assessment.detail}</p>{m.history.length>0 && <details className="mt-2"><summary className="cursor-pointer">Measurement history ({m.history.length})</summary><div className="max-h-64 overflow-auto mt-2"><table className="w-full text-xs text-left"><thead><tr><th>Date</th><th>Actual</th><th>Assessment</th></tr></thead><tbody>{m.history.map((h,i)=><tr key={i}><td>{new Date(h.measuredAt).toLocaleDateString()}</td><td>{h.actual ?? '—'}</td><td>{h.assessment.assessment==='below'?'Not met':h.assessment.assessment==='met'?'Met':'Requires review'}</td></tr>)}</tbody></table></div></details>}</div>)}
                <button className="btn-secondary mt-1" onClick={() => onNavigate('decision-record', row.workspace_id)}>Open Decision Record</button>
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
