import DecisionOutcomeMeasurements from '../components/DecisionOutcomeMeasurements';
import { useState } from 'react';
import DecisionOutcomesPanel from '../components/DecisionOutcomesPanel';
import DecisionApprovalPanel from '../components/DecisionApprovalPanel';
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

// Owner sign-off is an alternative authorization pathway, not a stage after
// approval — the sequential path ends at "approved".
const LIFECYCLE_PATH = ['draft', 'under_review', 'approved'] as const;
const LIFECYCLE_LABEL: Record<string, string> = {
  draft: 'Draft', under_review: 'Under Review', approved: 'Approved', owner_signed_off: 'Owner Signed-off', rejected: 'Rejected',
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
  const tabs = ['Overview', 'Governance', 'Evidence', 'Ownership', 'Authorization', 'Audit Trail', 'Versions', 'Outcomes'] as const;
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
  const authTab = () => setSelection({ id: workspaceId, tab: 'Authorization' });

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

  // Governance prerequisite summary for the Overview tab (same evaluation the
  // Governance tab renders in full).
  const governanceEval = useQuery({
    queryKey: ['user', user?.id, 'decision-record-governance-summary', workspaceId, lifecycle.data?.status ?? 'draft', lifecycle.data?.approval_cycle ?? 0],
    enabled: !!user && !!workspace && !loading && !error,
    retry: false,
    queryFn: () => fetchGovernanceEvaluation(workspaceId!),
  });

  // Evidence and outcome summaries for the Overview tab (counts only; detail
  // lives in the Evidence / Outcomes tabs).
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
  const currentStageIndex = LIFECYCLE_PATH.indexOf((governanceStatus ?? 'draft') as typeof LIFECYCLE_PATH[number]);
  const effectiveStageIndex = governanceStatus === 'owner_signed_off' ? LIFECYCLE_PATH.indexOf('approved') : currentStageIndex;
  const isRejected = governanceStatus === 'rejected';
  const authorizationLabel = lifecycleError ? 'Status unavailable'
    : governanceStatus === 'owner_signed_off' ? 'Approved and owner signed-off — authorization complete for this version.'
    : governanceStatus === 'approved' ? 'Approved by independent approval. Owner sign-off has not been recorded for this version.'
    : governanceStatus === 'under_review' ? 'Submitted for independent approval — authorization in progress.'
    : governanceStatus === 'rejected' ? 'Rejected. Authorized owners may reopen this decision.'
    : 'Draft — not yet submitted for authorization.';
  return <main className="min-h-screen px-4 sm:px-8 py-6 pb-28" style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}>
    {loading || (!!workspace && record.isPending && !error) ? <p>Loading decision record…</p> : error || record.error || !workspace || !record.data ? <div role="alert"><p>This decision is unavailable or access could not be verified.</p><button className="btn-secondary mt-4" onClick={back}>Back to Decision Ledger</button></div> : <>
      <div className="flex flex-wrap justify-between items-start gap-3 mb-5">
        <div className="min-w-0">
          <button className="btn-secondary mb-3" onClick={back}>← Back to Decision Ledger</button>
          <p className="section-label">Decision Record</p>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <h1 className="text-2xl font-bold break-words">{record.data.name}</h1>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold" style={{ color: statusPill.color, background: statusPill.background }}>{statusPill.label}</span>
            {record.data.decision_origin && <span className="text-xs px-2 py-1 rounded-full" style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-secondary)' }}>Origin: {origins[record.data.decision_origin] || record.data.decision_origin}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => onNavigate('workspace-hub', workspace.id)}>Open in War Room</button>
          {(workspace.role === 'owner' || workspace.role === 'admin') && <button className="btn-secondary" onClick={() => onNavigate('workspace-settings', workspace.id)}>Ownership & settings</button>}
          {!lifecycle.isPending && !lifecycle.isError && lifecycle.data?.status === 'draft' && canSubmitHere && (
            <button className="btn-primary flex items-center gap-1.5" onClick={() => { setStageChoice(old => ({ ...old, click: old.click + 1 })); setSelection({ id: workspaceId, tab: 'Authorization' }); }}>
              <Send className="w-4 h-4" />
              Submit for Approval
            </button>
          )}
        </div>
      </div>
      <section className="panel p-4 mb-5 space-y-3" aria-label="Decision lifecycle">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 className="font-semibold">Decision lifecycle</h2>
          <button className="btn-secondary" onClick={authTab}>View authorization actions</button>
        </div>
        {lifecycleError ? <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Governance status unavailable.</p> : (
          <>
            <ol className="flex flex-wrap items-stretch gap-0 list-none p-0 m-0">
              {LIFECYCLE_PATH.map((key, i) => {
                const reached = !lifecycle.isPending && effectiveStageIndex >= i && !isRejected;
                const active = !lifecycle.isPending && governanceStatus === key;
                return (
                  <li key={key} className="flex-1 min-w-[8rem] flex items-center">
                    <button type="button" disabled={lifecycle.isPending} onClick={() => { setStageChoice(old => ({id: workspaceId, stage: key, click: old.click + 1})); setSelection({id: workspaceId, tab: 'Authorization'}); }} aria-current={active ? 'step' : undefined} className="w-full rounded-lg border px-3 py-2 text-sm text-left" style={{borderColor: active ? 'var(--signal)' : reached ? '#16a34a' : 'var(--app-border)', color: active ? 'var(--signal)' : reached ? '#16a34a' : 'var(--app-text-secondary)', background: active ? 'var(--signal-bg, rgba(124,58,237,0.06))' : 'transparent'}}>
                      <span className="flex items-center gap-1.5 font-semibold">{reached && !active ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}{LIFECYCLE_LABEL[key]}</span>
                      <span className="block text-xs font-normal" style={{color:'var(--app-text-secondary)'}}>{['Starting point', 'Independent review', 'Authorization recorded'][i]}</span>
                    </button>
                    {i < LIFECYCLE_PATH.length - 1 && <span aria-hidden="true" className="hidden lg:block w-4 h-0.5 mx-1 shrink-0" style={{background: effectiveStageIndex > i && !isRejected ? '#16a34a' : 'var(--app-border)'}} />}
                  </li>
                );
              })}
              {isRejected && (
                <li className="min-w-[8rem]"><span className="block rounded-lg border px-3 py-2 text-sm" role="status" style={{borderColor:'#dc2626',color:'#dc2626'}}>Rejected</span></li>
              )}
              {governanceStatus === 'owner_signed_off' && (
                <li className="min-w-[8rem]"><span className="block rounded-lg border px-3 py-2 text-sm" role="status" style={{borderColor:'#1d4ed8',color:'#1d4ed8',background:'#dbeafe'}}>Owner Signed-off</span></li>
              )}
            </ol>
            <p className="text-xs" style={{color:'var(--app-text-secondary)'}}>Owner sign-off is an alternative authorization pathway for eligible owners, recorded separately from independent approval — not a stage that follows approval. Rejection, withdrawal, amendment and resubmission behave as recorded on the Authorization tab.</p>
            <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{lifecycle.isPending ? 'Loading governance status…' : governanceStatus === 'draft' ? 'Submit for independent review or record owner sign-off if eligible.' : governanceStatus === 'under_review' ? 'Review actions depend on your assigned role.' : governanceStatus === 'rejected' ? 'Authorized owners may reopen this decision.' : 'Authorized owners may amend this decision and seek a new approval or sign-off.'}</p>
          </>
        )}
      </section>
      <section className="panel p-4 sm:p-6 mb-6 space-y-3" aria-label="Decision journey">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Decision journey</h2>
          <FeatureGuide guideId="decision-record" />
        </div>
        {lifecycleError ? <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Journey stages unavailable.</p> : (
          <ol className="space-y-2">
            {(() => {
              const s = governanceStatus ?? 'draft';
              const cycle = lifecycle.data?.approval_cycle ?? 0;
              const stage = (label: string, state: 'completed' | 'outstanding' | 'blocked' | 'pending' | 'not_applicable' | 'unavailable', detail: string, clickable: boolean) => ({ label, state, detail, clickable });
              const stages = [
                stage('Record the decision context', s === 'draft' && !record.data.description ? 'outstanding' : 'completed',
                  s === 'draft' && !record.data.description ? 'Add the context and rationale before submitting.' : 'Context and rationale recorded.', false),
                stage('Attach evidence (when required by policy)', evalData && evalData.policies_apply && evalData.require_institutional_authority ? (evidenceSummary.data && evidenceSummary.data.total > 0 ? 'completed' : 'outstanding') : 'not_applicable',
                  'Evidence claims registered on the Evidence tab.', true),
                stage('Satisfy policy prerequisites', evalData && evalData.policies_apply ? (evalData.blockers.length === 0 && evalData.requirements.every(r => r.satisfied) ? 'completed' : evalData.blockers.length > 0 ? 'blocked' : 'outstanding') : 'not_applicable',
                  evalData && evalData.policies_apply ? (evalData.blockers.length > 0 ? 'Policy blockers must be resolved first.' : evalData.requirements.every(r => r.satisfied) ? 'All policy requirements satisfied.' : 'Some policy requirements are outstanding.') : 'No organization policy applies.', true),
                stage('Authorization', s === 'approved' || s === 'owner_signed_off' ? 'completed' : s === 'under_review' ? 'pending' : s === 'rejected' ? 'blocked' : 'outstanding',
                  s === 'approved' ? `Authorized by independent approval in cycle ${cycle}.` : s === 'owner_signed_off' ? 'Authorized by owner sign-off.' : s === 'under_review' ? `Awaiting authorization in cycle ${cycle}.` : s === 'rejected' ? 'Rejected; reopen to continue.' : 'Submit for approval to start this stage.', true),
                stage('Outcome commitments and reviews', s === 'approved' || s === 'owner_signed_off' ? ((outcomeSummary.data?.metric_count ?? 0) > 0 ? 'completed' : 'outstanding') : 'not_applicable',
                  (outcomeSummary.data?.metric_count ?? 0) > 0 ? `${outcomeSummary.data?.metric_count} committed metric(s); latest measurement ${outcomeSummary.data?.latest_measurement_at ? new Date(outcomeSummary.data.latest_measurement_at).toLocaleDateString() : 'none'}.` : 'Define an outcome plan on the Outcomes tab.', true),
              ];
              const STATE_STYLE: Record<string, { icon: string; color: string }> = {
                completed: { icon: '✓', color: '#16a34a' },
                outstanding: { icon: '○', color: '#d97706' },
                blocked: { icon: '×', color: '#dc2626' },
                pending: { icon: '…', color: '#2563eb' },
                not_applicable: { icon: '—', color: 'var(--app-text-secondary)' },
                unavailable: { icon: '?', color: 'var(--app-text-secondary)' },
              };
              return stages.map(st => {
                const sty = STATE_STYLE[st.state];
                const content = (
                  <>
                    <span aria-hidden="true" className="font-bold flex-shrink-0" style={{ color: sty.color }}>{sty.icon}</span>
                    <span>
                      <span className="font-semibold" style={{ color: st.state === 'not_applicable' ? 'var(--app-text-secondary)' : 'var(--app-text-primary)' }}>{st.label}</span>
                      {' '}
                      <span style={{color:'var(--app-text-secondary)'}}>{st.detail}</span>
                    </span>
                  </>
                );
                return st.clickable ? (
                  <li key={st.label}>
                    <button type="button" onClick={st.label === 'Authorization' ? authTab : () => setSelection({ id: workspaceId, tab: st.label === 'Attach evidence (when required by policy)' ? 'Evidence' : st.label === 'Satisfy policy prerequisites' ? 'Governance' : 'Outcomes' })} className="w-full text-left flex items-start gap-2.5 text-sm py-0.5 hover:opacity-80 transition-opacity">
                      {content}
                    </button>
                  </li>
                ) : (
                  <li key={st.label} className="flex items-start gap-2.5 text-sm">
                    {content}
                  </li>
                );
              });
            })()}
          </ol>
        )}
        <p className="text-xs" style={{color:'var(--app-text-secondary)'}}>
          {governanceStatus === 'draft'
            ? 'Next: satisfy outstanding prerequisites, then submit for approval from the Authorization tab.'
            : governanceStatus === 'under_review'
            ? 'Next: authorization actions live on the Authorization tab; the trail records every step.'
            : governanceStatus === 'rejected'
            ? 'Next: authorized owners can reopen this decision to amend and resubmit.'
            : 'Next: review outcome commitments on the Outcomes tab as results come in.'}
        </p>
        <button className="text-sm font-medium underline" style={{ color: 'var(--signal)' }} onClick={authTab}>Open the Authorization tab</button>
      </section>
      <nav aria-label="Decision record sections" className="flex gap-1 overflow-x-auto border-b mb-6" style={{borderColor:'var(--app-border)'}}>
        {tabs.map(item => <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => setSelection({id:workspaceId,tab:item})} className="whitespace-nowrap px-4 py-3 text-sm font-semibold border-b-2" style={{borderColor:tab===item?'var(--signal)':'transparent',color:tab===item?'var(--signal)':'var(--app-text-secondary)'}}>{item}</button>)}
      </nav>
      {tab === 'Overview' && <section className="panel p-4 sm:p-6 mb-6 space-y-4">
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div><dt>Origin (self-reported)</dt><dd className="font-semibold">{record.data.decision_origin ? origins[record.data.decision_origin] || record.data.decision_origin : 'Not recorded'}</dd>{record.data.decision_origin_model && <dd className="break-words">{record.data.decision_origin_model}</dd>}</div>
          <div><dt>Registered on</dt><dd>{new Date(record.data.created_at).toLocaleDateString()}</dd></div>
          <div><dt>Access role</dt><dd>{workspace.role}</dd></div>
          {record.data.decision_origin && <><div><dt>Source system (reported)</dt><dd className="break-words">{record.data.decision_source_system || 'Not recorded'}</dd></div><div><dt>Model version (reported)</dt><dd className="break-words">{record.data.decision_model_version || 'Not recorded'}</dd></div><div><dt>External reference (reported)</dt><dd className="break-words">{record.data.decision_external_reference || 'Not recorded'}</dd></div><div><dt>Original decision time (reported)</dt><dd>{record.data.decision_original_at ? new Date(record.data.decision_original_at).toLocaleString() : 'Not recorded'}</dd></div></>}
        </dl>
        <div><h2 className="font-semibold mb-2">{record.data.decision_origin ? 'Registered recommendation and rationale' : 'Decision context'}</h2><p className="whitespace-pre-wrap break-words text-sm">{record.data.description || 'No context recorded.'}</p></div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border p-4 space-y-2" style={{borderColor:'var(--app-border)'}}>
            <h3 className="font-semibold flex items-center gap-2 text-sm"><ShieldCheck className="w-4 h-4" />Governance requirements</h3>
            {governanceEval.isPending && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Loading policy status…</p>}
            {governanceEval.isError && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Policy status unavailable. <button className="underline" onClick={() => void governanceEval.refetch()}>Retry</button></p>}
            {evalData && !evalData.policies_apply && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{evalData.reason_code === 'PERSONAL_WORKSPACE' ? 'Personal workspace — organization decision policies do not apply.' : 'No active decision policy applies; the default approval workflow governs this decision.'}</p>}
            {evalData && evalData.policies_apply && (
              <div className="space-y-2 text-sm">
                <p style={{color:'var(--app-text-secondary)'}}>Applicable {evalData.evaluation_mode === 'bound' ? 'policy versions bound to this approval cycle' : 'active policies'}: {evalData.applied_policies.map(p => `${p.name} (v${p.version_number})`).join(', ')}.</p>
                {evalData.requirements.length > 0 ? (
                  <ul className="space-y-1">
                    {evalData.requirements.map(r => (
                      <li key={r.code} className="flex items-start gap-1.5 text-sm">
                        {r.satisfied ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" style={{color:'#16a34a'}} /> : <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0" style={{color:'#d97706'}} />}
                        <span>{r.label} — {r.satisfied ? 'satisfied' : 'outstanding'}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p style={{color:'var(--app-text-secondary)'}}>No mandatory requirements beyond independent approval.</p>}
                {evalData.blockers.map(b => <p key={b.code} className="text-sm" role="alert" style={{color:'var(--negative, #dc2626)'}}>{b.message}</p>)}
                <p className="text-xs" style={{color:'var(--app-text-secondary)'}}>Satisfying these prerequisites is not authorization. <button className="underline" onClick={()=>setSelection({id:workspaceId,tab:'Governance'})}>Open the Governance tab</button> for full detail.</p>
              </div>
            )}
          </div>
          <div className="rounded-xl border p-4 space-y-2" style={{borderColor:'var(--app-border)'}}>
            <h3 className="font-semibold flex items-center gap-2 text-sm"><Clock className="w-4 h-4" />Authorization status</h3>
            <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{authorizationLabel}</p>
            <p className="text-xs" style={{color:'var(--app-text-secondary)'}}>Approval cycle: {lifecycle.data?.approval_cycle ?? 0}{lifecycle.data?.submitted_at ? ` · Submitted ${new Date(lifecycle.data.submitted_at).toLocaleDateString()}` : ' · Not submitted'}. Actual approval records are on the <button className="underline" onClick={authTab}>Authorization tab</button>.</p>
            <h3 className="font-semibold flex items-center gap-2 text-sm pt-2"><FileText className="w-4 h-4" />Evidence summary</h3>
            {evidenceSummary.isPending && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Loading evidence…</p>}
            {evidenceSummary.isError && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Evidence summary unavailable.</p>}
            {evidenceSummary.data && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{evidenceSummary.data.total} evidence claim{evidenceSummary.data.total === 1 ? '' : 's'}: {evidenceSummary.data.verified} verified · {evidenceSummary.data.not_verified} not verified · {evidenceSummary.data.pending} pending review. <button className="underline" onClick={()=>setSelection({id:workspaceId,tab:'Evidence'})}>Open Evidence</button>.</p>}
            <h3 className="font-semibold flex items-center gap-2 text-sm pt-2"><Target className="w-4 h-4" />Outcome summary</h3>
            {outcomeSummary.isPending && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Loading outcomes…</p>}
            {outcomeSummary.isError && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Outcome summary unavailable.</p>}
            {outcomeSummary.data && <p className="text-sm" style={{color:'var(--app-text-secondary)'}}>{outcomeSummary.data.metric_count} success metric{outcomeSummary.data.metric_count === 1 ? '' : 's'} ({outcomeSummary.data.primary_metrics} primary) · review date {outcomeSummary.data.review_date ?? 'not scheduled'} · latest measurement {outcomeSummary.data.latest_measurement_at ? new Date(outcomeSummary.data.latest_measurement_at).toLocaleDateString() : 'none recorded'} · {outcomeSummary.data.review_count} post-implementation review{outcomeSummary.data.review_count === 1 ? '' : 's'}. <button className="underline" onClick={()=>setSelection({id:workspaceId,tab:'Outcomes'})}>Open Outcomes</button>.</p>}
          </div>
        </div>
        <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>Registration does not independently verify the source or establish the original decision date.</p>
      </section>}
      {tab === 'Ownership' && <section className="panel p-5 space-y-3"><h2 className="font-semibold">Decision ownership</h2><p className="text-sm">Your workspace access role: <strong>{workspace.role}</strong>. This is not necessarily the accountable decision owner.</p><p className="text-sm">Domain owners and backup owners are managed in workspace settings.</p>{(workspace.role === 'owner' || workspace.role === 'admin') && <button className="btn-secondary" onClick={() => onNavigate('workspace-settings',workspace.id)}>Manage ownership & settings</button>}</section>}
      {tab === 'Governance' && <DecisionGovernanceTab key={workspace.id} workspaceId={workspace.id} refreshKey={`${lifecycle.data?.status ?? 'unknown'}-${lifecycle.data?.approval_cycle ?? 0}`} />}
      {tab === 'Authorization' && user && <DecisionApprovalPanel key={workspace.id} workspaceId={workspace.id} currentUserId={user.id} requestedStage={stageChoice.id === workspaceId ? stageChoice.stage : undefined} stageRequest={stageChoice.click} onChanged={() => { void lifecycle.refetch(); }} onOpenSection={t => setSelection({ id: workspaceId, tab: t })} />}
      {tab === 'Outcomes' && user && <DecisionOutcomesPanel key={workspace.id} workspaceId={workspace.id} userId={user.id} canEdit={(workspace.role === 'owner' || workspace.role === 'admin') && !lifecycle.isError && !lifecycle.isPending && lifecycle.data?.status === 'draft'} onChanged={() => { void lifecycle.refetch(); }} />}
      {tab === 'Outcomes' && user && <DecisionOutcomeMeasurements key={`${workspace.id}-${lifecycle.data?.status ?? 'unknown'}-${('current_version_id' in (lifecycle.data ?? {}) ? (lifecycle.data as {current_version_id?:string}).current_version_id : '')}`} workspaceId={workspace.id} userId={user.id} versionId={lifecycle.data?.status === 'approved' && 'current_version_id' in lifecycle.data ? lifecycle.data.current_version_id : null} canRecord={(workspace.role === 'owner' || workspace.role === 'admin') && !lifecycle.isError && !lifecycle.isPending && lifecycle.data?.status === 'approved'} onChanged={() => { void lifecycle.refetch(); }} />}
      {tab === 'Versions' && <DecisionVersionHistory key={workspace.id} workspaceId={workspace.id} refreshKey={`${lifecycle.data?.status ?? 'unknown'}-${lifecycle.data?.approval_cycle ?? 0}`} />}
      {tab === 'Evidence' && (workspace.role === 'owner' || workspace.role === 'admin') && (lifecycle.data?.status === 'draft' ? <ExternalEvidenceForm key={workspace.id} workspaceId={workspace.id}/> : <p className="text-sm mb-4">Evidence registration requires a draft decision.</p>)}
      {(tab === 'Evidence' || tab === 'Audit Trail') && <TimelineView key={`${workspace.id}-${tab}`} workspaceId={workspace.id} workspaceName={record.data.name} onBack={back} section={tab === 'Evidence' ? 'evidence' : 'audit'} />}
    </>}
  </main>;
}
