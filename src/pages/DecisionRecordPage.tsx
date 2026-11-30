import DecisionOutcomeMeasurements from '../components/DecisionOutcomeMeasurements';
import { useState } from 'react';
import DecisionOutcomesPanel from '../components/DecisionOutcomesPanel';
import DecisionApprovalPanel from '../components/DecisionApprovalPanel';
import ApprovalPanelErrorBoundary from '../components/ApprovalPanelErrorBoundary';
import DecisionGovernanceTab from '../components/DecisionGovernanceTab';
import DecisionVersionHistory from '../components/DecisionVersionHistory';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useUserWorkspaces } from '../hooks/useWorkspaceAccess';
import { supabase } from '../lib/supabase';
import { canSubmitDecision } from '../lib/approverEligibility';
import { FLAGS } from '../lib/featureFlags';
import { fetchGovernanceEvaluation, type GovernanceEvaluation } from '../lib/governancePolicy';
import FeatureGuide from '../components/FeatureGuide';
import { TimelineView } from './DecisionTrailPage';
import { CheckCircle2, XCircle, Clock, ShieldCheck, FileText, Target, Send } from 'lucide-react';

const origins: Record<string, string> = { openai: 'OpenAI', anthropic: 'Claude / Anthropic', google: 'Gemini / Google', microsoft: 'Microsoft Copilot', internal_ai: 'Internal AI agent', human: 'Human', other: 'Other' };

const STATUS_PILL: Record<string, { label: string; color: string; background: string }> = {
  draft: { label: 'Draft', color: '#334155', background: '#e2e8f0' },
  under_review: { label: 'Under Review', color: '#92400e', background: '#fef3c7' },
  approved: { label: 'Approved', color: '#166534', background: '#dcfce7' },
  owner_signed_off: { label: 'Owner Signed-off', color: '#1d4ed8', background: '#dbeafe' },
  rejected: { label: 'Rejected', color: '#991b1b', background: '#fee2e2' },
  unknown: { label: 'Unknown', color: '#334155', background: '#e2e8f0' },
};

function ExternalEvidenceForm({ workspaceId }: { workspaceId: string }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [open,setOpen] = useState(false);
  const [statement,setStatement] = useState('');
  const [kind,setKind] = useState('external_ai');
  const [name,setName] = useState('');
  const [reference,setReference] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const field = 'block w-full rounded-lg border p-2 mt-1';
  const style = {background:'var(--app-bg)',color:'var(--app-text-primary)',borderColor:'var(--app-border)'};
  return <section className="panel p-4 mb-4 space-y-3">
    <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">Evidence Register</h2><button className="btn-secondary" disabled={busy} onClick={()=>setOpen(!open)}>{open?'Close':'+ Register evidence'}</button></div>
    {open && <form className="space-y-3" onSubmit={async e=>{e.preventDefault();if(busy||!statement.trim())return;setBusy(true);setMessage('');try {
      const {error}=await supabase.rpc('register_external_evidence',{p_workspace_id:workspaceId,p_statement:statement.trim(),p_source_kind:kind,p_source_name:name.trim(),p_source_reference:reference.trim()});
      if(error)throw error;
      setStatement('');setName('');setReference('');setOpen(false);setMessage('Evidence registered. Expand the new evidence claim to attach supporting documents.');
      await client.invalidateQueries({queryKey:['user',user?.id,'decision-trail',workspaceId]});
    } catch(err) {setMessage(typeof err==='object'&&err&&'message' in err?String(err.message):'Registration failed. Refresh before retrying.');} finally {setBusy(false);}}}>
      <label className="block text-sm">Source category<select className={field} style={style} value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries({external_ai:'External AI output',human:'Human-provided evidence',research:'Research or publication',business_data:'Internal business data',other:'Other'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="block text-sm">Evidence statement<textarea className={field} style={style} rows={4} required maxLength={10000} value={statement} onChange={e=>setStatement(e.target.value)}/></label>
      <label className="block text-sm">Source name (optional)<input className={field} style={style} maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="block text-sm">Source URL or reference (optional)<input className={field} style={style} maxLength={2000} value={reference} onChange={e=>setReference(e.target.value)}/></label>
      <p className="text-xs">Evidence is initially unverified. Registration does not establish accuracy or source authenticity.</p>
      <button className="btn-secondary" type="submit" disabled={busy||!statement.trim()}>{busy?'Registering…':'Register unverified evidence'}</button>
    </form>}
    {message&&<p role="status" className="text-sm break-words">{message}</p>}
  </section>;
}

export default function DecisionRecordPage({ workspaceId, onNavigate }: { workspaceId: string | null; onNavigate: (page: string, id?: string) => void }) {
  const { user } = useAuth();
  const tabs = ['Overview', 'Preparation', 'Review', 'Approval', 'Results', 'History'] as const;
  type RecordTab = typeof tabs[number];
  const [selection, setSelection] = useState<{id: string | null; tab: RecordTab}>({id: workspaceId, tab: 'Overview'});
  const [stageChoice, setStageChoice] = useState<{id: string | null; stage: string; click: number}>({id: null, stage: '', click: 0});
  const tab = selection.id === workspaceId ? selection.tab : 'Overview';
  const { workspaces, loading, error } = useUserWorkspaces();
  const workspace = workspaces.find(w => w.id === workspaceId && w.source !== 'slack');
  const record = useQuery({
    queryKey: ['user', user?.id, 'decision-record', workspaceId],
    enabled: !!user && !!workspace && !loading && !error,
    queryFn: async () => {
      const { data, error } = await supabase.from('workspaces')
        .select('id, name, description, decision_origin, decision_origin_model, decision_source_system, decision_external_reference, decision_model_version, decision_original_at, created_at')
        .eq('id', workspaceId!).single();
      if (error) throw error;
      return data;
    },
  });
  const lifecycle = useQuery({
    queryKey: ['user', user?.id, 'decision-record-status', workspaceId],
    enabled: !!user && !!workspace && !loading && !error,
    queryFn: async () => {
      const { data, error } = await supabase.from('decision_lifecycles').select('status, approval_cycle, current_version_id, submitted_at').eq('workspace_id', workspaceId!).maybeSingle();
      if (error) throw error;
      if (!data) return { status: 'draft', approval_cycle: 0, current_version_id: null as string | null, submitted_at: null as string | null, ownerSignedOff: false };
      let ownerSignedOff = false;
      if (data.status === 'approved' && data.current_version_id) {
        const result = await supabase.from('decision_owner_signoffs').select('id').eq('workspace_id', workspaceId!).eq('version_id', data.current_version_id).maybeSingle();
        if (result.error) throw result.error;
        ownerSignedOff = !!result.data;
      }
      return { ...data, ownerSignedOff };
    },
  });
  const governanceStatus = lifecycle.data?.ownerSignedOff ? 'owner_signed_off' : lifecycle.data?.status;

  // Mirrors the submitter check in decision_lifecycle_action: workspace role,
  // designated owner override, or registered domain owner/backup for the
  // decision's category. Kept in step with the shared eligibility helper.
  const submitEligibility = useQuery({
    queryKey: ['user', user?.id, 'decision-record-submit-eligibility', workspaceId],
    enabled: !!user && !!workspace && !loading && !error,
    queryFn: async () => {
      const [memberRes, wsRes, ownersRes] = await Promise.all([
        supabase.from('workspace_members').select('role').eq('workspace_id', workspaceId!).eq('user_id', user!.id).maybeSingle(),
        supabase.from('workspaces').select('owner_id, decision_category, decision_owner_override_user_id').eq('id', workspaceId!).maybeSingle(),
        supabase.from('domain_owners').select('category_key, owner_user_id, backup_owner_user_id').eq('workspace_id', workspaceId!),
      ]);
      const firstError = [memberRes, wsRes, ownersRes].find(r => r.error)?.error;
      if (firstError) throw firstError;
      const ws = wsRes.data;
      const domainMatch = (ownersRes.data ?? []).find(d => d.category_key === ws?.decision_category);
      const isDecisionOwner = !!ws && (
        ws.owner_id === user!.id ||
        ws.decision_owner_override_user_id === user!.id ||
        domainMatch?.owner_user_id === user!.id ||
        domainMatch?.backup_owner_user_id === user!.id
      );
      return canSubmitDecision({
        role: (memberRes.data?.role as string | null) ?? null,
        isDecisionOwner,
        authorityGrantsEnabled: FLAGS.authorityGrants,
        hasAuthorityGrant: false,
      });
    },
  });
  const canSubmitHere = submitEligibility.data === true;

  const governanceEval = useQuery({
    queryKey: ['user', user?.id, 'decision-record-governance-summary', workspaceId, lifecycle.data?.status ?? 'draft', lifecycle.data?.approval_cycle ?? 0],
    enabled: !!user && !!workspace && !loading && !error,
    retry: false,
    queryFn: () => fetchGovernanceEvaluation(workspaceId!),
  });

  const evidenceSummary = useQuery({
    queryKey: ['user', user?.id, 'decision-record-evidence-summary', workspaceId],
    enabled: !!user && !!workspace && !loading && !error,
    queryFn: async () => {
      const { data, error } = await supabase.from('decision_claims').select('verification_status').eq('workspace_id', workspaceId!);
      if (error) throw error;
      const rows = data ?? [];
      const by = (s: string) => rows.filter(r => r.verification_status === s).length;
      return { total: rows.length, verified: by('verified'), not_verified: by('not_verified'), pending: by('pending') };
    },
  });
  const outcomeSummary = useQuery({
    queryKey: ['user', user?.id, 'decision-record-outcome-summary', workspaceId],
    enabled: !!user && !!workspace && !loading && !error,
    queryFn: async () => {
      const [plan, metrics, measurements, reviews] = await Promise.all([
        supabase.from('decision_outcome_plans').select('review_date').eq('workspace_id', workspaceId!).maybeSingle(),
        supabase.from('decision_outcome_metrics').select('id, is_primary').eq('workspace_id', workspaceId!),
        supabase.from('decision_outcome_measurements').select('measured_at').eq('workspace_id', workspaceId!).order('measured_at', { ascending: false }).limit(1),
        supabase.from('decision_outcome_reviews').select('id').eq('workspace_id', workspaceId!),
      ]);
      const firstError = [plan, metrics, measurements, reviews].find(r => r.error)?.error;
      if (firstError) throw firstError;
      return {
        review_date: plan.data?.review_date ?? null,
        metric_count: metrics.data?.length ?? 0,
        primary_metrics: metrics.data?.filter(m => m.is_primary).length ?? 0,
        latest_measurement_at: measurements.data?.[0]?.measured_at ?? null,
        review_count: reviews.data?.length ?? 0,
      };
    },
  });

  const back = () => onNavigate('decision-ledger');
  const evalData: GovernanceEvaluation | null | undefined = governanceEval.data ?? null;
  const statusPill = STATUS_PILL[governanceStatus ?? 'unknown'] ?? STATUS_PILL.unknown;
  const lifecycleError = lifecycle.isError;
  const status = lifecycleError ? 'unknown' : governanceStatus ?? 'draft';
  const isAdminHere = workspace?.role === 'owner' || workspace?.role === 'admin';

  // Contextual primary action: one button, derived from the real decision data
  // and the viewer's permissions. Interface state only — no new lifecycle status.
  const nextAction = (() => {
    if (status === 'under_review') return { label: 'Track Approval Progress', tab: 'Approval' as RecordTab };
    if (status === 'rejected') return { label: 'Review Decision', tab: 'Approval' as RecordTab };
    if (status === 'approved' || status === 'owner_signed_off') {
      return (outcomeSummary.data?.metric_count ?? 0) > 0
        ? { label: 'Review Outcomes', tab: 'Results' as RecordTab }
        : { label: 'Record Results', tab: 'Results' as RecordTab };
    }
    if (!record.data?.description) return { label: 'Prepare Decision', tab: 'Preparation' as RecordTab };
    if (evalData?.policies_apply && evalData.blockers.length > 0) return { label: 'Review Requirements', tab: 'Review' as RecordTab };
    if (canSubmitHere) return { label: 'Submit for Approval', tab: 'Approval' as RecordTab };
    return { label: 'View Approval Setup', tab: 'Approval' as RecordTab };
  })();
  const gotoTab = (t: RecordTab) => {
    if (t === 'Approval') setStageChoice(old => ({ ...old, click: old.click + 1 }));
    setSelection({ id: workspaceId, tab: t });
  };

  // Simplified business journey — guidance only; the canonical lifecycle lives
  // in decision_lifecycles and is unchanged.
  const journey = [
    {
      label: 'Prepare',
      state: record.data?.description ? 'completed' : 'outstanding',
      detail: record.data?.description ? 'Context, ownership and supporting information recorded.' : 'Describe the decision, who is responsible and what supports it.',
      tab: 'Preparation' as RecordTab,
    },
    {
      label: 'Review',
      state: !evalData || !evalData.policies_apply ? 'completed'
        : evalData.blockers.length > 0 ? 'blocked'
        : evalData.requirements.every(r => r.satisfied) ? 'completed' : 'outstanding',
      detail: !evalData || !evalData.policies_apply ? 'No organization policy adds requirements for this decision.'
        : evalData.blockers.length > 0 ? 'Policy blockers must be resolved before submission.'
        : evalData.requirements.every(r => r.satisfied) ? 'All policy requirements are satisfied.' : 'Some policy requirements are outstanding.',
      tab: 'Review' as RecordTab,
    },
    {
      label: 'Approve',
      state: status === 'approved' || status === 'owner_signed_off' ? 'completed'
        : status === 'under_review' ? 'pending'
        : status === 'rejected' ? 'blocked' : 'outstanding',
      detail: status === 'approved' ? `Authorized by independent approval in cycle ${lifecycle.data?.approval_cycle ?? 0}.`
        : status === 'owner_signed_off' ? 'Authorized by owner sign-off.'
        : status === 'under_review' ? `Awaiting approval in cycle ${lifecycle.data?.approval_cycle ?? 0}.`
        : status === 'rejected' ? 'Rejected. An authorized owner can reopen the decision.' : 'Select approvers and submit the decision.',
      tab: 'Approval' as RecordTab,
    },
    {
      label: 'Track Results',
      state: status !== 'approved' && status !== 'owner_signed_off' ? 'not_applicable'
        : (outcomeSummary.data?.metric_count ?? 0) > 0 ? 'completed' : 'outstanding',
      detail: status !== 'approved' && status !== 'owner_signed_off' ? 'Available once the decision is approved.'
        : (outcomeSummary.data?.metric_count ?? 0) > 0 ? 'Outcome commitments recorded; track actual results here.' : 'Define the expected results to track after approval.',
      tab: 'Results' as RecordTab,
    },
  ];
  const JOURNEY_STYLE: Record<string, { icon: string; color: string }> = {
    completed: { icon: '✓', color: '#16a34a' },
    outstanding: { icon: '○', color: '#d97706' },
    blocked: { icon: '×', color: '#dc2626' },
    pending: { icon: '…', color: '#2563eb' },
    not_applicable: { icon: '—', color: 'var(--app-text-secondary)' },
  };

  return <main className="min-h-screen px-4 sm:px-8 py-6 pb-28" style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}>
    {loading || (!!workspace && record.isPending && !error) ? <p>Loading decision record…</p> : error || record.error || !workspace || !record.data ? <div role="alert"><p>This decision is unavailable or access could not be verified.</p><button className="btn-secondary mt-4" onClick={back}>Back to Decision Ledger</button></div> : <>
      <div className="flex flex-wrap justify-between items-start gap-3 mb-5">
        <div className="min-w-0">
          <button className="btn-secondary mb-3" onClick={back}>← Back to Decision Ledger</button>
          <p className="section-label">Decision Record</p>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <h1 className="text-2xl font-bold break-words">{record.data.name}</h1>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold" style={{ color: statusPill.color, background: statusPill.background }}>{statusPill.label}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <FeatureGuide guideId="decision-record" />
          <button className="btn-secondary" onClick={() => onNavigate('workspace-hub', workspace.id)}>Open in War Room</button>
          {isAdminHere && <button className="btn-secondary" onClick={() => onNavigate('workspace-settings', workspace.id)}>Ownership & settings</button>}
          {!lifecycleError && (
            <button className="btn-primary flex items-center gap-1.5" onClick={() => gotoTab(nextAction.tab)}>
              {nextAction.label === 'Submit for Approval' ? <Send className="w-4 h-4" /> : null}
              {nextAction.label}
            </button>
          )}
        </div>
      </div>

      <section className="panel p-4 sm:p-6 mb-6 space-y-3" aria-label="Decision journey">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Where this decision stands</h2>
          <span className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>{statusPill.label}</span>
        </div>
        {lifecycleError || governanceEval.isError ? <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>The journey could not be fully loaded. <button className="underline" onClick={() => { void lifecycle.refetch(); void governanceEval.refetch(); }}>Retry</button></p> : (
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 list-none p-0 m-0">
            {journey.map(st => {
              const sty = JOURNEY_STYLE[st.state] ?? JOURNEY_STYLE.outstanding;
              return (
                <li key={st.label}>
                  <button type="button" onClick={() => gotoTab(st.tab)} className="w-full h-full text-left rounded-lg border px-3 py-2.5 transition-colors hover:opacity-85" style={{ borderColor: 'var(--app-border)' }}>
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <span aria-hidden="true" style={{ color: sty.color }}>{sty.icon}</span>
                      {st.label}
                      {st.state === 'outstanding' || st.state === 'blocked' ? <span className="text-[11px] font-semibold" style={{ color: sty.color }}>{st.state === 'blocked' ? 'Blocked' : 'Needs attention'}</span> : null}
                    </span>
                    <span className="block text-xs mt-1" style={{ color: 'var(--app-text-secondary)' }}>{st.detail}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <nav aria-label="Decision record sections" className="flex gap-1 overflow-x-auto border-b mb-6" style={{borderColor:'var(--app-border)'}}>
        {tabs.map(item => <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => setSelection({id:workspaceId,tab:item})} className="whitespace-nowrap px-4 py-3 text-sm font-semibold border-b-2" style={{borderColor:tab===item?'var(--signal)':'transparent',color:tab===item?'var(--signal)':'var(--app-text-secondary)'}}>{item}</button>)}
      </nav>

      {tab === 'Overview' && <section className="panel p-4 sm:p-6 mb-6 space-y-4">
        <div>
          <h2 className="font-semibold mb-1">What is this decision about?</h2>
          <p className="whitespace-pre-wrap break-words text-sm">{record.data.description || 'No context recorded yet. Use Prepare Decision to add the context and rationale.'}</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border p-4 space-y-2" style={{borderColor:'var(--app-border)'}}>
            <h3 className="font-semibold flex items-center gap-2 text-sm"><Target className="w-4 h-4" />Expected business results</h3>
            {outcomeSummary.isPending && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Loading expected results…</p>}
            {outcomeSummary.isError && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Expected results are unavailable.</p>}
            {outcomeSummary.data && (outcomeSummary.data.metric_count > 0
              ? <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{outcomeSummary.data.metric_count} success metric{outcomeSummary.data.metric_count === 1 ? '' : 's'} defined ({outcomeSummary.data.primary_metrics} primary) · review date {outcomeSummary.data.review_date ?? 'not scheduled'}. <button className="underline" onClick={() => gotoTab('Results')}>Open Results</button>.</p>
              : <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>No expected results recorded yet. Defining them before approval helps everyone judge success later. <button className="underline" onClick={() => gotoTab('Results')}>Define expected results</button>.</p>)}
            <h3 className="font-semibold flex items-center gap-2 text-sm pt-2"><FileText className="w-4 h-4" />Supporting information</h3>
            {evidenceSummary.isPending && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Loading evidence…</p>}
            {evidenceSummary.isError && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Evidence summary unavailable.</p>}
            {evidenceSummary.data && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{evidenceSummary.data.total} evidence claim{evidenceSummary.data.total === 1 ? '' : 's'}: {evidenceSummary.data.verified} verified · {evidenceSummary.data.not_verified} not verified · {evidenceSummary.data.pending} pending review. <button className="underline" onClick={() => gotoTab('Preparation')}>Open Preparation</button>.</p>}
          </div>
          <div className="rounded-xl border p-4 space-y-2" style={{borderColor:'var(--app-border)'}}>
            <h3 className="font-semibold flex items-center gap-2 text-sm"><Clock className="w-4 h-4" />Approval progress</h3>
            <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{statusPill.label}. {status === 'under_review' ? `Awaiting approval in cycle ${lifecycle.data?.approval_cycle ?? 0}${lifecycle.data?.submitted_at ? `, submitted ${new Date(lifecycle.data.submitted_at).toLocaleDateString()}` : ''}.` : status === 'approved' || status === 'owner_signed_off' ? 'Authorization is complete for the current version.' : 'Not yet submitted for approval.'} <button className="underline" onClick={() => gotoTab('Approval')}>Open Approval</button>.</p>
            {evalData && evalData.policies_apply && (evalData.blockers.length > 0 || !evalData.requirements.every(r => r.satisfied)) && (
              <div>
                <h3 className="font-semibold flex items-center gap-2 text-sm pt-2"><ShieldCheck className="w-4 h-4" />Needs attention</h3>
                {evalData.blockers.map(b => <p key={b.code} className="text-sm" role="alert" style={{color:'var(--negative, #dc2626)'}}>{b.message}</p>)}
                {evalData.requirements.filter(r => !r.satisfied).map(r => <p key={r.code} className="text-sm" style={{color:'var(--app-text-secondary)'}}>{r.label} — outstanding.</p>)}
                <p className="text-xs" style={{color:'var(--app-text-secondary)'}}><button className="underline" onClick={() => gotoTab('Review')}>Open Review</button> to resolve these.</p>
              </div>
            )}
          </div>
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium" style={{ color: 'var(--app-text-secondary)' }}>Registration details</summary>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-3">
            <div><dt>Origin (self-reported)</dt><dd className="font-semibold">{record.data.decision_origin ? origins[record.data.decision_origin] || record.data.decision_origin : 'Not recorded'}</dd></div>
            <div><dt>Registered on</dt><dd className="font-semibold">{new Date(record.data.created_at).toLocaleDateString()}</dd></div>
            <div><dt>Your access role</dt><dd className="font-semibold">{workspace.role}</dd></div>
            {record.data.decision_origin && <><div><dt>Source system (reported)</dt><dd className="break-words">{record.data.decision_source_system || 'Not recorded'}</dd></div><div><dt>Model version (reported)</dt><dd className="break-words">{record.data.decision_model_version || 'Not recorded'}</dd></div><div><dt>External reference (reported)</dt><dd className="break-words">{record.data.decision_external_reference || 'Not recorded'}</dd></div><div><dt>Original decision time (reported)</dt><dd>{record.data.decision_original_at ? new Date(record.data.decision_original_at).toLocaleString() : 'Not recorded'}</dd></div></>}
          </dl>
          <p className="text-xs mt-2" style={{ color: 'var(--app-text-secondary)' }}>Registration does not independently verify the source or establish the original decision date.</p>
        </details>
      </section>}

      {tab === 'Preparation' && <div className="space-y-4 mb-6">
        <section className="panel p-4 sm:p-6 space-y-2">
          <h2 className="font-semibold">What is this decision and why now?</h2>
          <p className="text-sm whitespace-pre-wrap break-words">{record.data.description || 'No context recorded yet.'}</p>
          {isAdminHere && <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>The decision context and rationale are edited from the decision's source: <button className="underline" onClick={() => onNavigate('workspace-settings', workspace.id)}>Ownership & settings</button> or the War Room analysis.</p>}
        </section>
        <section className="panel p-4 sm:p-6 space-y-2">
          <h2 className="font-semibold">Who is responsible for this decision?</h2>
          <p className="text-sm">Your workspace access role: <strong>{workspace.role}</strong>. This is not necessarily the accountable decision owner. The decision owner prepares and submits the decision; approvers judge it independently; contributors supply analysis and evidence.</p>
          <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>Domain owners and backup owners are managed in workspace settings.</p>
          {isAdminHere && <button className="btn-secondary" onClick={() => onNavigate('workspace-settings', workspace.id)}>Manage ownership & settings</button>}
        </section>
        <section className="panel p-4 sm:p-6 space-y-2">
          <h2 className="font-semibold">What do we expect to achieve?</h2>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>Define the expected business results, success metrics and review dates before submitting for approval.</p>
          {user && <DecisionOutcomesPanel key={workspace.id} workspaceId={workspace.id} userId={user.id} canEdit={isAdminHere && !lifecycle.isError && !lifecycle.isPending && lifecycle.data?.status === 'draft'} onChanged={() => { void lifecycle.refetch(); }} />}
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold px-1">What information supports this decision?</h2>
          {isAdminHere && lifecycle.data?.status === 'draft' && <ExternalEvidenceForm key={workspace.id} workspaceId={workspaceId!} />}
          {isAdminHere && lifecycle.data && lifecycle.data.status !== 'draft' && <p className="text-sm px-1">Evidence registration requires a draft decision.</p>}
          <TimelineView key={`${workspace.id}-evidence`} workspaceId={workspace.id} workspaceName={record.data.name} onBack={back} section="evidence" />
        </section>
        <section className="panel p-4 sm:p-6 space-y-2">
          <h2 className="font-semibold">Explore alternatives and analysis</h2>
          <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>Deeper analysis lives in the War Room: AI deliberation, the Decision Map and scenario comparisons.</p>
          <button className="btn-secondary" onClick={() => onNavigate('workspace-hub', workspace.id)}>Open in War Room</button>
        </section>
      </div>}

      {tab === 'Review' && <div className="space-y-4 mb-6">
        <section className="panel p-4 sm:p-6 space-y-2">
          <h2 className="font-semibold">Is this decision ready for approval?</h2>
          {governanceEval.isPending && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Checking policy requirements…</p>}
          {governanceEval.isError && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Policy status unavailable. <button className="underline" onClick={() => void governanceEval.refetch()}>Retry</button></p>}
          {evalData && !evalData.policies_apply && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{evalData.reason_code === 'PERSONAL_WORKSPACE' ? 'Personal workspace — organization decision policies do not apply. The default approval workflow governs this decision.' : 'No active decision policy applies; the default approval workflow governs this decision.'}</p>}
          {evalData && evalData.policies_apply && (
            <div className="space-y-2 text-sm">
              <p style={{color:'var(--app-text-secondary)'}}>Applicable {evalData.evaluation_mode === 'bound' ? 'policy versions bound to this approval cycle' : 'active policies'}: {evalData.applied_policies.map(p => `${p.name} (v${p.version_number})`).join(', ')}.</p>
              {evalData.blockers.length > 0 ? (
                <div className="rounded-lg p-3 space-y-1" style={{ background: 'rgba(220,38,38,0.06)', border: '1px solid rgba(220,38,38,0.25)' }}>
                  <p className="font-semibold" style={{ color: 'var(--negative, #dc2626)' }}>Blocking submission</p>
                  {evalData.blockers.map(b => <p key={b.code} style={{ color: 'var(--negative, #dc2626)' }}>{b.message}</p>)}
                </div>
              ) : <p className="font-medium" style={{color:'#16a34a'}}>No policy blockers — this decision can be submitted once approvers are chosen.</p>}
              <ul className="space-y-1">
                {evalData.requirements.map(r => (
                  <li key={r.code} className="flex items-start gap-1.5">
                    {r.satisfied ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" style={{color:'#16a34a'}} /> : <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0" style={{color:'#d97706'}} />}
                    <span>{r.label} — {r.satisfied ? 'satisfied' : 'outstanding'}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs" style={{color:'var(--app-text-secondary)'}}>Mandatory items must be resolved before submission; optional recommendations do not block approval.</p>
            </div>
          )}
          {evalData && evalData.policies_apply && evalData.blockers.length > 0 && (
            <div className="flex gap-3 flex-wrap pt-1">
              <button className="text-sm font-medium underline" style={{ color: 'var(--signal)' }} onClick={() => gotoTab('Preparation')}>Open Preparation to add evidence</button>
            </div>
          )}
        </section>
        <DecisionGovernanceTab key={workspace.id} workspaceId={workspace.id} refreshKey={`${lifecycle.data?.status ?? 'unknown'}-${lifecycle.data?.approval_cycle ?? 0}`} />
      </div>}

      {tab === 'Approval' && user && <div className="space-y-4 mb-6">
        <section className="panel p-4 sm:p-6 space-y-1">
          <h2 className="font-semibold">Who needs to approve this decision?</h2>
          <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>The decision owner submits; the selected approvers decide independently. Decision ownership and approval responsibility are separate — being an approver never grants administrative rights.</p>
        </section>
        <ApprovalPanelErrorBoundary resetKey={`${workspace.id}-${stageChoice.click}`}>
          <DecisionApprovalPanel key={workspace.id} workspaceId={workspace.id} currentUserId={user.id} requestedStage={stageChoice.id === workspaceId ? stageChoice.stage : undefined} stageRequest={stageChoice.click} onChanged={() => { void lifecycle.refetch(); }} onOpenSection={t => setSelection({ id: workspaceId, tab: t === 'Governance' ? 'Review' : 'Preparation' })} />
        </ApprovalPanelErrorBoundary>
      </div>}

      {tab === 'Results' && user && <div className="space-y-4 mb-6">
        <section className="panel p-4 sm:p-6 space-y-1">
          <h2 className="font-semibold">Did this decision achieve its intended results?</h2>
          <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{status === 'approved' || status === 'owner_signed_off' ? 'The authorized commitments are locked below; record actual measurements to compare performance against targets.' : 'Define the expected results now — they are shown to approvers and become the baseline for measuring success after approval.'}</p>
        </section>
        <DecisionOutcomesPanel key={workspace.id} workspaceId={workspace.id} userId={user.id} canEdit={isAdminHere && !lifecycle.isError && !lifecycle.isPending && lifecycle.data?.status === 'draft'} onChanged={() => { void lifecycle.refetch(); }} />
        <DecisionOutcomeMeasurements key={`${workspace.id}-${lifecycle.data?.status ?? 'unknown'}-${('current_version_id' in (lifecycle.data ?? {}) ? (lifecycle.data as {current_version_id?:string}).current_version_id : '')}`} workspaceId={workspace.id} userId={user.id} versionId={lifecycle.data?.status === 'approved' && 'current_version_id' in lifecycle.data ? lifecycle.data.current_version_id : null} canRecord={isAdminHere && !lifecycle.isError && !lifecycle.isPending && lifecycle.data?.status === 'approved'} onChanged={() => { void lifecycle.refetch(); }} />
      </div>}

      {tab === 'History' && <div className="space-y-4 mb-6">
        <section className="panel p-4 sm:p-6 space-y-1">
          <h2 className="font-semibold">Complete decision history</h2>
          <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Every recorded event, version and authorization for this decision. This view is read-only; submission and approval actions live on the Approval tab.</p>
        </section>
        <DecisionVersionHistory key={workspace.id} workspaceId={workspace.id} refreshKey={`${lifecycle.data?.status ?? 'unknown'}-${lifecycle.data?.approval_cycle ?? 0}`} />
        <TimelineView key={`${workspace.id}-audit`} workspaceId={workspace.id} workspaceName={record.data.name} onBack={back} section="audit" />
      </div>}
    </>}
  </main>;
}
