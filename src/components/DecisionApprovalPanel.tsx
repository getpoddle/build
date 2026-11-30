import { useState, useEffect, useCallback, useMemo } from 'react';
import { CheckCircle2, XCircle, Send, RotateCcw, Loader2, AlertCircle, Clock, Search, Check, Landmark } from 'lucide-react';
import { supabase } from '../lib/supabase';
import DecisionVersionHistory from './DecisionVersionHistory';
import DecisionFinancialCommitments from './DecisionFinancialCommitments';
import { roleLabel, uniqueDisplayNames } from '../lib/approverDisplay';
import { approverNameOrNull, type ApproverProfile } from '../lib/approverIdentity';
import { approverCountLabel, toggleApproverSelection } from '../lib/approverSelection';
import { approverEligibility, canSubmitDecision, ineligibilityLabel, type EligibilityInputs } from '../lib/approverEligibility';
import { fetchGovernanceEvaluation, type GovernanceEvaluation } from '../lib/governancePolicy';
import { FLAGS } from '../lib/featureFlags';

type LifecycleStatus = 'draft' | 'under_review' | 'approved' | 'rejected';

interface Lifecycle {
  status: LifecycleStatus;
  approver_user_id: string | null;
  submitted_at: string | null;
  decision_note: string | null;
  approval_cycle: number;
  current_version_id: string | null;
}

type LifecycleAction = 'submit' | 'approve' | 'reject' | 'request_changes' | 'reopen' | 'withdraw' | 'amend';

interface DirectoryEntry {
  name: string;
  role: string;
}

interface DecisionApprovalPanelProps {
  workspaceId: string;
  currentUserId: string;
  onChanged?: () => void;
  requestedStage?: string;
  stageRequest?: number;
  onOpenSection?: (tab: 'Governance' | 'Evidence') => void;
}

const STATUS_STYLE: Record<LifecycleStatus, { label: string; color: string; background: string }> = {
  draft: { label: 'Draft', color: '#334155', background: '#e2e8f0' },
  under_review: { label: 'Under Review', color: '#92400e', background: '#fef3c7' },
  approved: { label: 'Approved', color: '#166534', background: '#dcfce7' },
  rejected: { label: 'Rejected', color: '#991b1b', background: '#fee2e2' },
};

const FORMER_MEMBER_LABEL = 'a former workspace member';

function formatDate(value: string | null): string {
  if (!value) return '';
  return new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export default function DecisionApprovalPanel({ workspaceId, currentUserId, onChanged, requestedStage, stageRequest, onOpenSection }: DecisionApprovalPanelProps) {
  const [lifecycle, setLifecycle] = useState<Lifecycle | null>(null);
  const [directory, setDirectory] = useState<Record<string, DirectoryEntry>>({});
  const [soloOwnerEligible, setSoloOwnerEligible] = useState(false);
  const [ownerSignoff, setOwnerSignoff] = useState<{ signed_by_name: string | null; signed_by_role: string; note: string } | null>(null);
  const [currentVersionNumber, setCurrentVersionNumber] = useState<number | null>(null);
  const [canSubmit, setCanSubmit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selectedApprover, setSelectedApprover] = useState('');
  const [selectedMulti, setSelectedMulti] = useState<string[]>([]);
  const [multiRows, setMultiRows] = useState<Array<{id:string;approval_cycle:number;approver_user_id:string;outcome:string;approver_name:string|null;decided_at:string|null}>>([]);
  const [multiEnabled, setMultiEnabled] = useState(true);
  const [approverQuery, setApproverQuery] = useState('');
  const [note, setNote] = useState('');
  const [stageHint, setStageHint] = useState('');
  const [mode, setMode] = useState<'idle' | 'reject' | 'changes' | 'amend'>('idle');
  const [governance, setGovernance] = useState<GovernanceEvaluation | null>(null);
  const load = useCallback(async () => {
    setError('');
    const [lcRes, memberRes, wsRes, ownersRes, versionRes] = await Promise.all([
      supabase.from('decision_lifecycles').select('status, approver_user_id, submitted_at, decision_note, approval_cycle, current_version_id').eq('workspace_id', workspaceId).maybeSingle(),
      supabase.from('workspace_members').select('user_id, role, profiles(full_name, first_name, last_name, username)').eq('workspace_id', workspaceId),
      supabase.from('workspaces').select('owner_id, decision_category, decision_owner_override_user_id').eq('id', workspaceId).maybeSingle(),
      supabase.from('domain_owners').select('category_key, owner_user_id, backup_owner_user_id').eq('workspace_id', workspaceId),
      supabase.from('decision_versions').select('id, version_number').eq('workspace_id', workspaceId),
    ]);
    const firstError = [lcRes, memberRes, wsRes, ownersRes, versionRes].find(r => r.error)?.error;
    if (firstError) {
      setError('Approval status could not be loaded.');
      setLoading(false);
      return;
    }

    const members = (memberRes.data ?? []) as Array<{ user_id: string; role: string; profiles: Array<ApproverProfile> }>;
    const myRole = members.find(m => m.user_id === currentUserId)?.role ?? null;
    const ws = wsRes.data;
    const domainMatch = (ownersRes.data ?? []).find(d => d.category_key === ws?.decision_category);
    const isDecisionOwner = !!ws && (
      ws.owner_id === currentUserId ||
      ws.decision_owner_override_user_id === currentUserId ||
      domainMatch?.owner_user_id === currentUserId ||
      domainMatch?.backup_owner_user_id === currentUserId
    );

    setCanSubmit(canSubmitDecision({
      role: myRole,
      isDecisionOwner,
      authorityGrantsEnabled: FLAGS.authorityGrants,
      hasAuthorityGrant: false,
    } as EligibilityInputs));

    const nextDirectory: Record<string, DirectoryEntry> = {};
    for (const m of members) {
      const profile = m.profiles[0];
      nextDirectory[m.user_id] = {
        name: approverNameOrNull(profile) ?? `Member ID ${m.user_id.slice(0, 8)}`,
        role: m.role,
      };
    }
    setDirectory(nextDirectory);
    setSoloOwnerEligible(myRole === 'owner' && members.filter(m => m.role === 'owner' || m.role === 'admin').length === 1);

    const lc = (lcRes.data as Lifecycle | null) ?? { status: 'draft', approver_user_id: null, submitted_at: null, decision_note: null, approval_cycle: 0, current_version_id: null };
    setLifecycle(lc);
    const {data: multiData, error: multiError} = await supabase.from('decision_multi_approvals')
      .select('id,approval_cycle,approver_user_id,outcome,approver_name,decided_at')
      .eq('workspace_id',workspaceId).order('approval_cycle',{ascending:false});
    if (!multiError) {
      const all = multiData ?? [];
      const latest = all.length ? all[0].approval_cycle : -1;
      setMultiRows(all.filter(r => r.approval_cycle === latest));
    } else { setMultiRows([]); }
    const versions = (versionRes.data ?? []) as Array<{ id: string; version_number: number }>;
    setCurrentVersionNumber(versions.find(v => v.id === lc.current_version_id)?.version_number ?? null);
    if (lc.current_version_id && lc.status === 'approved') {
      const { data: signoff } = await supabase.from('decision_owner_signoffs')
        .select('signed_by_name, signed_by_role, note').eq('version_id', lc.current_version_id).maybeSingle();
      setOwnerSignoff(signoff ?? null);
    } else {
      setOwnerSignoff(null);
    }
    try {
      setGovernance(await fetchGovernanceEvaluation(workspaceId));
    } catch {
      setGovernance(null);
    }
    setLoading(false);
  }, [workspaceId, currentUserId]);

  useEffect(() => { void load(); }, [load]);

  const policyApplies = !!governance?.policies_apply;

  const approvers = useMemo(() => {
    const eligible = Object.entries(directory)
      .filter(([userId, entry]) => approverEligibility(entry, {
        currentUserId,
        userId,
        requiredAuthorities: policyApplies && governance ? governance.designated_authorities : [],
        authorityGrantsEnabled: FLAGS.authorityGrants,
      }).eligible)
      .map(([userId, entry]) => ({ user_id: userId, ...entry }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const labels = uniqueDisplayNames(eligible.map(a => ({ userId: a.user_id, name: a.name })));
    return eligible.map(a => ({ ...a, label: labels.get(a.user_id) ?? a.name }));
  }, [directory, currentUserId, governance]);

  // Members who exist in the directory but fail the server-side approver rules,
  // each with the exact reason. Shown read-only beneath the eligible list.
  const ineligibleApprovers = useMemo(() => {
    const requiredAuthorities = policyApplies && governance ? governance.designated_authorities : [];
    return Object.entries(directory)
      .map(([userId, entry]) => ({ userId, ...entry, check: approverEligibility(entry, {
        currentUserId,
        userId,
        requiredAuthorities,
        authorityGrantsEnabled: FLAGS.authorityGrants,
      }) }))
      .filter(x => !x.check.eligible && !x.check.reasons.includes('self'))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [directory, currentUserId, governance]);

  const policyRequiredApprovers = useMemo(() => {
    const requiredAuthorities = policyApplies && governance ? governance.designated_authorities : [];
    return approvers.filter(a => requiredAuthorities.includes(a.user_id));
  }, [approvers, governance]);

  useEffect(() => {
    if (loading || !requestedStage || !stageRequest) return;
    const status = lifecycle?.status ?? 'draft';
    const assigned = status === 'under_review' && lifecycle?.approver_user_id === currentUserId;
    const multiPending = status === 'under_review' && lifecycle?.approver_user_id === null && multiRows.some(r => r.approval_cycle === lifecycle?.approval_cycle && r.approver_user_id === currentUserId && r.outcome === 'pending');
    setMode('idle');
    let hint = '';
    switch (requestedStage) {
      case 'draft':
        if (status === 'approved' && canSubmit) { setMode('amend'); hint = 'Explain what is changing and confirm the amendment below.'; }
        else if (status === 'rejected' && canSubmit) hint = 'Use Reopen as Draft below.';
        else if (status === 'under_review' && (assigned || multiPending)) { setMode('changes'); hint = 'Describe the changes needed to return this decision to Draft.'; }
        else if (status === 'under_review' && canSubmit) hint = 'Use Withdraw submission below.';
        else hint = status === 'draft' ? 'This decision is already Draft.' : 'Only an authorized owner or assigned reviewer can return this decision to Draft.';
        break;
      case 'under_review':
        hint = status === 'under_review' ? 'This decision is already under review.' : status !== 'draft' ? 'Return the decision to Draft before submitting for review.' : !canSubmit ? 'Only an authorized decision owner can submit for review.' : approvers.length === 0 ? 'Add another workspace owner or admin before submitting for independent review. Owner Sign-off is a separate action.' : 'Select an independent approver below and submit for approval.';
        break;
      case 'approved':
        hint = status === 'approved' && !ownerSignoff ? 'This decision is already approved.' : assigned || multiPending ? 'Use the approval button below to record your independent approval.' : 'Independent approval requires a submitted decision and an assigned approver. Owner Sign-off does not count as independent approval.';
        break;
      case 'owner_signed_off':
        hint = status === 'approved' && ownerSignoff ? 'Owner Sign-off has already been recorded for this version.' : status === 'draft' && soloOwnerEligible && canSubmit && approvers.length === 0 ? 'Enter a reason in the Owner Sign-off form below and confirm.' : 'Owner Sign-off requires a Draft decision and an eligible sole workspace owner without an independent approver.';
        break;
      case 'rejected':
        if (assigned || multiPending) { setMode('reject'); hint = 'Enter the reason for rejection and confirm below.'; }
        else hint = status === 'rejected' ? 'This decision is already rejected.' : 'Only an assigned independent approver can reject a decision under review.';
        break;
    }
    setStageHint(hint);
  }, [stageRequest, requestedStage, loading, lifecycle, currentUserId, canSubmit, multiRows, approvers, ownerSignoff, soloOwnerEligible]);

  async function runAction(action: LifecycleAction, payload: { note?: string | null; approver?: string | null }) {
    setBusy(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('decision_lifecycle_action', {
      p_workspace_id: workspaceId,
      p_action: action,
      p_note: payload.note ?? null,
      p_approver_user_id: payload.approver ?? null,
    });
    setBusy(false);
    if (rpcError || !data) {
      setError(rpcError?.message || 'The status could not be changed. Please try again.');
      return;
    }
    setLifecycle(data as Lifecycle);
    setMode('idle');
    setNote('');
    setSelectedApprover('');
    setApproverQuery('');
    onChanged?.();
    void load();
  }

  async function multiSubmit() {
    setBusy(true); setError('');
    const {error: e} = await supabase.rpc('decision_multi_submit', {
      p_workspace_id: workspaceId, p_approvers: selectedMulti, p_note: note.trim() || null,
    });
    setBusy(false);
    if (e) {setError(e.message); return;}
    setNote(''); setSelectedMulti([]); onChanged?.(); void load();
  }

  async function multiAction(action: 'approve'|'reject'|'request_changes'|'withdraw') {
    setBusy(true); setError('');
    const {error: e} = await supabase.rpc('decision_multi_action', {
      p_workspace_id: workspaceId, p_action: action, p_note: note.trim() || null,
    });
    setBusy(false);
    if (e) {setError(e.message); return;}
    setMode('idle'); setNote(''); onChanged?.(); void load();
  }

  async function signOffAsOwner() {
    setBusy(true);
    setError('');
    const { error: signoffError } = await supabase.rpc('decision_owner_signoff', {
      p_workspace_id: workspaceId, p_note: note.trim(),
    });
    setBusy(false);
    if (signoffError) {
      setError(signoffError.message);
      return;
    }
    setNote('');
    onChanged?.();
    void load();
  }

  const status = lifecycle?.status ?? 'draft';
  const style = status === 'approved' && ownerSignoff ? {label: 'Owner Signed-off', color: '#1d4ed8', background: '#dbeafe'} : STATUS_STYLE[status];
  const activeMulti = status === 'under_review' && lifecycle?.approver_user_id === null && multiRows.some(r => r.approval_cycle === lifecycle?.approval_cycle);
  const myMultiPending = activeMulti && multiRows.some(r => r.approver_user_id === currentUserId && r.outcome === 'pending');
  const isAssignedApprover = status === 'under_review' && lifecycle?.approver_user_id === currentUserId;
  const approverEntry = lifecycle?.approver_user_id ? directory[lifecycle.approver_user_id] : undefined;
  const approverName = approverEntry?.name ?? FORMER_MEMBER_LABEL;
  const isResubmission = status === 'draft' && (lifecycle?.approval_cycle ?? 0) > 0;
  const query = approverQuery.trim().toLowerCase();
  const visibleApprovers = query
    ? approvers.filter(a => a.label.toLowerCase().includes(query))
    : approvers;
  const selected = approvers.find(a => a.user_id === selectedApprover) ?? null;
  const policyBlockers = policyApplies && governance ? governance.blockers : [];
  const requiredApprovers = policyApplies ? governance?.min_independent_approvers ?? 0 : 0;
  const requiredAuthorities = policyApplies ? governance?.designated_authorities ?? [] : [];
  const authorityNames = requiredAuthorities.map(id => directory[id]?.name ?? 'Member').join(', ');
  const authorityNotSelected = requiredAuthorities.length > 0 && !requiredAuthorities.every(id => selectedMulti.includes(id));
  const multiProgressLabel = requiredApprovers > 0
    ? `${selectedMulti.length} of ${Math.max(requiredApprovers, 2)} approvers selected${requiredAuthorities.length > 0 ? ` · ${requiredAuthorities.filter(id => selectedMulti.includes(id)).length} of ${requiredAuthorities.length} required authorities included` : ''}`
    : approverCountLabel(selectedMulti.length, approvers.length);
  const multiMinRequired = Math.max(2, requiredApprovers);

  // With exactly one eligible approver, select them up front: the Submit button
  // requires a selection, and a click handler cannot fire while it is disabled.
  useEffect(() => {
    if (!loading && approvers.length === 1 && selectedApprover !== approvers[0].user_id) {
      setSelectedApprover(approvers[0].user_id);
    }
  }, [loading, approvers, selectedApprover]);

  const noteConfig = mode === 'reject'
    ? { label: 'Reason for rejection (required)', action: 'reject' as const, button: 'Confirm rejection' }
    : mode === 'amend'
      ? { label: 'What is changing (required)', action: 'amend' as const, button: 'Reopen for amendment' }
      : { label: 'What needs to change (required)', action: 'request_changes' as const, button: 'Return to Draft' };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-2">
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--app-text-muted)' }} />
      </div>
    );
  }

  return (
    <section className="panel p-4 mb-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'var(--app-text-muted)' }}>Status</span>
          <span
            className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold"
            style={{ color: style.color, background: style.background }}
          >
            {style.label}
          </span>
        </div>
      </div>

      {stageHint && <p role="status" className="text-sm rounded-lg border p-3" style={{borderColor:'var(--app-border)'}}>{stageHint}</p>}

      {status === 'under_review' && !activeMulti && (
        <div className="p-3 rounded-lg space-y-1" style={{ border: '1px solid var(--app-border)' }}>
          <p className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--app-text)' }}>
            <Clock className="w-3.5 h-3.5 flex-shrink-0" />
            Awaiting approval from {isAssignedApprover ? 'you' : approverName}
          </p>
          {isAssignedApprover && policyApplies && governance!.require_institutional_authority && (
            <p className="text-xs font-semibold" style={{ color: 'var(--app-text-primary)' }}>
              <Landmark className="w-3.5 h-3.5 inline mr-1" />
              Your institutional authority will be verified when you approve. Expired or revoked authority cannot approve.
            </p>
          )}
          {approverEntry && !isAssignedApprover && (
            <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
              {roleLabel(approverEntry.role)}
            </p>
          )}
          <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
            Decision Version {currentVersionNumber ?? '?'} · Approval cycle {lifecycle?.approval_cycle ?? 0} · Submitted {formatDate(lifecycle?.submitted_at ?? null)}
          </p>
        </div>
      )}

      {(activeMulti || (multiRows.length > 0 && multiRows[0].approval_cycle === lifecycle?.approval_cycle)) && (
        <div className="rounded-lg p-3 space-y-2" style={{border:'1px solid var(--app-border)'}}>
          <p className="text-sm font-semibold">Multi-approver workflow · {multiRows.filter(r=>r.outcome==='approved').length}/{multiRows.length} approved</p>
          <div className="h-2 rounded-full overflow-hidden" style={{background:'var(--app-border)'}}>
            <div className="h-full bg-green-600" style={{width:`${multiRows.length ? 100*multiRows.filter(r=>r.outcome==='approved').length/multiRows.length : 0}%`}} />
          </div>
          {multiRows.map(r=><div key={r.id} className="flex justify-between gap-3 text-xs py-1">
            <span>{r.approver_name || directory[r.approver_user_id]?.name || 'Workspace approver'}</span>
            <span className="font-semibold">{r.outcome === 'pending' ? 'Pending' : r.outcome.replace('_',' ')}</span>
          </div>)}
          <p className="text-xs" style={{color:'var(--app-text-muted)'}}>All approvers must approve the same decision version.</p>
        </div>
      )}

      {lifecycle?.decision_note && status !== 'under_review' && (
        <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
          Latest note: {lifecycle.decision_note}
        </p>
      )}

      {error && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg" style={{ background: 'var(--negative-bg)', border: '1px solid var(--negative)' }}>
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'var(--negative)' }} />
          <p className="text-xs font-medium" style={{ color: 'var(--negative)' }}>{error}</p>
        </div>
      )}

      {policyApplies && status === 'draft' && (
        <div className="p-3 rounded-lg space-y-1.5" style={{ border: '1px solid var(--app-border)' }}>
          <p className="text-sm font-semibold">Policy requirements apply to this decision</p>
          {policyBlockers.map(b => (
            <p key={b.code} className="text-xs" style={{ color: 'var(--negative)' }}>{b.message}</p>
          ))}
          {governance!.requirements.map(r => (
            <p key={r.code} className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
              {r.satisfied ? '✓' : '○'} {r.label}{!r.satisfied && ` — ${r.explanation}`}
            </p>
          ))}
          {requiredApprovers > 0 && <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>At least {requiredApprovers} independent approvers required by policy.</p>}
          {authorityNames && (
            <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
              Every designated approval authority must be selected as an approver{authorityNames ? `: ${authorityNames}.` : '.'}
            </p>
          )}
          {governance!.require_institutional_authority && (
            <p className="text-xs font-semibold" style={{ color: 'var(--app-text-primary)' }}>
              <Landmark className="w-3.5 h-3.5 inline mr-1" />
              Institutional authority required: every selected approver must hold a valid delegation of authority
              {governance!.financial_total != null && governance!.financial_currency
                ? ` covering ${governance!.financial_total} ${governance!.financial_currency}`
                : ''}
              . Approvers without valid, unexpired authority cannot approve this decision.
            </p>
          )}
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            Approval cycles in progress keep the policy versions they started under, even if these policies change later.
          </p>
        </div>
      )}

      {status === 'draft' && canSubmit && (
        <div className="space-y-3">
          {policyApplies && policyBlockers.length > 0 && (
            <div className="p-3 rounded-lg space-y-2" style={{ background: 'rgba(220,38,38,0.06)', border: '1px solid rgba(220,38,38,0.25)' }}>
              <p className="text-sm font-semibold" style={{ color: 'var(--negative, #dc2626)' }}>Submission is blocked until these are resolved</p>
              {policyBlockers.map(b => (
                <p key={b.code} className="text-xs" style={{ color: 'var(--negative, #dc2626)' }}>{b.message}</p>
              ))}
              {onOpenSection && (
                <div className="flex gap-3 flex-wrap">
                  <button type="button" className="text-xs font-medium underline" style={{ color: 'var(--signal)' }} onClick={() => onOpenSection('Governance')}>Open the Governance tab</button>
                  {governance!.require_institutional_authority && (
                    <button type="button" className="text-xs font-medium underline" style={{ color: 'var(--signal)' }} onClick={() => onOpenSection('Evidence')}>Open the Evidence tab</button>
                  )}
                </div>
              )}
            </div>
          )}
          {isResubmission && (!policyApplies || policyBlockers.length === 0) && (
            <>
              <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
                This decision was sent back or changed after an earlier submission. Explain what changed before resubmitting.
              </p>
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={3}
                placeholder="What changed since the last submission"
                className="input-modern text-sm w-full"
              />
            </>
          )}
          <div className="space-y-2">
            <p className="text-xs font-semibold" style={{ color: 'var(--app-text-secondary)' }}>Who approves this decision</p>
            {approvers.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--negative)' }}>
                {soloOwnerEligible ? 'No independent approver is available. You may use Owner Sign-off below, or add another owner/admin for independent approval.' : 'Independent approval requires another workspace owner or admin. Ask an owner to add an eligible approver.'}
              </p>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--app-text-muted)' }} />
                  <input
                    type="search"
                    value={approverQuery}
                    onChange={e => setApproverQuery(e.target.value)}
                    placeholder="Search owners and admins by name"
                    aria-label="Search approvers"
                    className="input-modern text-xs w-full"
                    style={{ paddingLeft: '2rem', padding: '0.5rem 0.625rem 0.5rem 2rem' }}
                  />
                </div>
                {requiredApprovers > 1 && (
                  <p className="text-xs" style={{ color: '#d97706' }}>
                    Policy requires at least {requiredApprovers} independent approvers — use the multi-approver selection below.
                  </p>
                )}
                <ul role="listbox" aria-label="Eligible approvers" className="max-h-56 overflow-y-auto rounded-lg divide-y" style={{ border: '1px solid var(--app-border)' }}>
                  {visibleApprovers.length === 0 ? (
                    <li className="px-3 py-2.5 text-xs" style={{ color: 'var(--app-text-muted)' }}>No approver matches "{approverQuery.trim()}".</li>
                  ) : visibleApprovers.map(a => {
                    const isSelected = a.user_id === selectedApprover;
                    return (
                      <li key={a.user_id} role="option" aria-selected={isSelected}>
                        <button
                          type="button"
                          onClick={() => setSelectedApprover(a.user_id)}
                          className="w-full text-left px-3 py-2 flex flex-col gap-0.5 transition-colors"
                          style={{ background: isSelected ? 'var(--app-surface-hover, rgba(148, 163, 184, 0.15))' : 'transparent', color: 'var(--app-text)' }}
                        >
                          <span className="text-sm font-medium">{a.label}{policyRequiredApprovers.some(p => p.user_id === a.user_id) && <span className="ml-1.5 text-[11px] font-semibold" style={{ color: '#d97706' }}>Policy-required</span>}</span>
                          <span className="text-[11px]" style={{ color: 'var(--app-text-secondary)' }}>
                            {roleLabel(a.role)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {ineligibleApprovers.length > 0 && (
                  <details className="text-xs rounded-lg" style={{ border: '1px solid var(--app-border)' }}>
                    <summary className="px-3 py-2 cursor-pointer" style={{ color: 'var(--app-text-secondary)' }}>
                      {ineligibleApprovers.length} workspace member{ineligibleApprovers.length === 1 ? '' : 's'} cannot be selected as approver
                    </summary>
                    <ul className="px-3 pb-2 space-y-1">
                      {ineligibleApprovers.map(x => (
                        <li key={x.userId} style={{ color: 'var(--app-text-secondary)' }}>
                          <span className="font-medium" style={{ color: 'var(--app-text)' }}>{x.name}</span> — {x.check.reasons.map(ineligibilityLabel).join('; ')}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {selected && (
                  <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
                    Selected approver: <span className="font-semibold" style={{ color: 'var(--app-text)' }}>{selected.label}</span>
                    {` · ${roleLabel(selected.role)}`}
                  </p>
                )}
              </>
            )}
          </div>
          {soloOwnerEligible && approvers.length === 0 && (
            <div className="space-y-2 p-3 rounded-lg" style={{ border: '1px solid var(--app-border)' }}>
              <p className="text-sm font-semibold" style={{ color: 'var(--app-text)' }}>Owner Sign-off (not independent approval)</p>
              <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
                As the sole workspace owner, you may record your own decision sign-off. This is explicitly marked as self-signoff in the audit trail and does not count as review by another person.
                {policyApplies ? ' Active policies are checked when you sign off: if they require independent approval or unmet prerequisites, the sign-off will be declined with the reason.' : ''}
              </p>
              <label htmlFor="owner-signoff-reason" className="text-xs font-semibold" style={{ color: 'var(--app-text-secondary)' }}>Reason for sign-off (required)</label>
              <textarea id="owner-signoff-reason" value={note} onChange={e => setNote(e.target.value)} rows={3}
                className="input-modern text-sm w-full" placeholder="Why are you signing off on this decision?" />
              <button type="button" className="btn-primary" onClick={signOffAsOwner} disabled={busy || !note.trim()}>
                {busy ? 'Recording sign-off…' : 'Record Owner Sign-off'}
              </button>
            </div>
          )}
          {approvers.length >= 2 && (
            <div className="space-y-2 p-3 rounded-lg" style={{border:'1px solid var(--app-border)'}}>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={multiEnabled} onChange={e=>setMultiEnabled(e.target.checked)} />
                Require multiple independent approvals
              </label>
              {multiEnabled && <>
                <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>Select at least two approvers. Every selected person must approve, and no one can approve their own decision.</p>
                {requiredAuthorities.length > 0 && (
                  <p className="text-xs font-semibold" style={{ color: authorityNotSelected ? '#d97706' : '#16a34a' }}>
                    {authorityNotSelected
                      ? `Include every designated approval authority: ${authorityNames}.`
                      : 'All designated approval authorities are included.'}
                  </p>
                )}
                {policyApplies && governance!.require_institutional_authority && (
                  <p className="text-xs font-semibold" style={{ color: 'var(--app-text-primary)' }}>
                    <Landmark className="w-3.5 h-3.5 inline mr-1" />
                    Every selected approver must hold valid institutional authority
                    {governance!.financial_total != null && governance!.financial_currency
                      ? ` covering ${governance!.financial_total} ${governance!.financial_currency}`
                      : ''}
                    . Authority is verified when you submit and again when each person approves.
                  </p>
                )}
                <ul aria-label="Approvers for independent approval" className="rounded-lg divide-y" style={{ border: '1px solid var(--app-border)' }}>
                  {approvers.map(a => {
                    const checked = selectedMulti.includes(a.user_id);
                    return (
                      <li key={a.user_id}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => setSelectedMulti(old => toggleApproverSelection(old, a.user_id))}
                          className="w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors"
                          style={{ background: checked ? 'var(--app-surface-hover, rgba(148, 163, 184, 0.15))' : 'transparent', color: 'var(--app-text)', boxShadow: checked ? 'inset 3px 0 0 #166534' : 'none' }}
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded"
                            style={{ border: checked ? '1px solid #166534' : '1px solid var(--app-border)', background: checked ? '#166534' : 'transparent', color: '#ffffff' }}
                          >
                            {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </span>
                          <span className="flex flex-col gap-0.5 min-w-0">
                            <span className="text-sm font-medium">{a.label}{policyRequiredApprovers.some(p => p.user_id === a.user_id) && <span className="ml-1.5 text-[11px] font-semibold" style={{ color: '#d97706' }}>Policy-required</span>}</span>
                            <span className="text-[11px]" style={{ color: 'var(--app-text-secondary)' }}>{roleLabel(a.role)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p aria-live="polite" className="text-xs font-semibold" style={{ color: 'var(--app-text)' }}>{multiProgressLabel}</p>
                  <button className="btn-primary" disabled={busy || selectedMulti.length < multiMinRequired || authorityNotSelected || (isResubmission && !note.trim())} onClick={multiSubmit}>
                    Submit for approval
                  </button>
                </div>
              </>}
            </div>
          )}
          {approvers.length > 0 && !(approvers.length >= 2 && multiEnabled) && (
            <>
              <button
                onClick={() => {
                  if (!selectedApprover && approvers.length === 1) setSelectedApprover(approvers[0].user_id);
                  runAction('submit', { approver: selectedApprover || approvers[0]?.user_id || null, note });
                }}
                disabled={busy || !selectedApprover || (isResubmission && !note.trim())}
                className="btn-primary flex items-center gap-1.5"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {isResubmission ? 'Resubmit for Approval' : 'Submit for Approval'}
              </button>
              {!selectedApprover && <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>Select an approver above to enable submission.</p>}
            </>
          )}
          {approvers.length === 0 && !soloOwnerEligible && (
            <p className="text-sm" role="status" style={{ color: 'var(--app-text-secondary)' }}>
              Submission is unavailable because no eligible approver exists yet. Ask a workspace owner or admin to join this workspace or promote an existing member — then return here to submit.
            </p>
          )}
        </div>
      )}

      {status === 'draft' && !canSubmit && (
        <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
          Only the decision owner — the workspace owner, an admin, a registered domain owner for this decision's category, or a designated owner override — can submit this decision for approval.
        </p>
      )}

      {myMultiPending && mode === 'idle' && (
        <div className="flex gap-2 flex-wrap">
          <button className="btn-primary" disabled={busy} onClick={()=>multiAction('approve')}>Approve my part</button>
          <button className="btn-secondary" disabled={busy} onClick={()=>setMode('changes')}>Request changes</button>
          <button className="btn-secondary" disabled={busy} onClick={()=>setMode('reject')}>Reject</button>
        </div>
      )}
      {isAssignedApprover && mode === 'idle' && (
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => runAction('approve', { note: null })} disabled={busy} className="btn-primary flex items-center gap-1.5">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            Approve
          </button>
          <button onClick={() => setMode('changes')} disabled={busy} className="btn-secondary">Request changes</button>
          <button onClick={() => setMode('reject')} disabled={busy} className="btn-secondary" style={{ color: 'var(--negative)' }}>Reject</button>
        </div>
      )}

      {activeMulti && canSubmit && mode === 'idle' && <button className="btn-secondary" disabled={busy} onClick={()=>multiAction('withdraw')}>Withdraw multi-approval request</button>}

      {status === 'under_review' && !activeMulti && canSubmit && !isAssignedApprover && mode === 'idle' && (
        <button onClick={() => runAction('withdraw', {})} disabled={busy} className="btn-secondary flex items-center gap-1.5">
          <RotateCcw className="w-4 h-4" />
          Withdraw submission
        </button>
      )}

      {(((isAssignedApprover || myMultiPending) && mode !== 'idle' && mode !== 'amend') || mode === 'amend') && (
        <div className="space-y-2">
          <label htmlFor="approval-action-note" className="block text-xs font-semibold" style={{ color: 'var(--app-text-secondary)' }}>
            {noteConfig.label}
          </label>
          <textarea
            id="approval-action-note"
            value={note}
            onChange={e => setNote(e.target.value)}
            rows={3}
            className="input-modern text-sm w-full"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => myMultiPending && mode !== 'amend' ? multiAction(noteConfig.action as 'reject'|'request_changes') : runAction(noteConfig.action, { note })}
              disabled={busy || !note.trim()}
              className="btn-primary"
            >
              {noteConfig.button}
            </button>
            <button onClick={() => { setMode('idle'); setNote(''); }} disabled={busy} className="btn-ghost">Cancel</button>
          </div>
        </div>
      )}

      {status === 'rejected' && canSubmit && (
        <button onClick={() => runAction('reopen', {})} disabled={busy} className="btn-secondary flex items-center gap-1.5">
          <RotateCcw className="w-4 h-4" />
          Reopen as Draft
        </button>
      )}

      {status === 'approved' && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: '#166534' }}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            {ownerSignoff ? 'Owner Sign-off recorded — not independently approved.' : 'This decision has been independently approved.'}
          </p>
          {canSubmit && mode === 'idle' && (
            <button onClick={() => setMode('amend')} disabled={busy} className="btn-secondary">Amend decision</button>
          )}
        </div>
      )}
      {status === 'approved' && ownerSignoff && (
        <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
          Signed by {ownerSignoff.signed_by_name || 'Name not recorded'} ({roleLabel(ownerSignoff.signed_by_role)}). Reason: {ownerSignoff.note}
        </p>
      )}
      {status === 'rejected' && !canSubmit && (
        <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: '#991b1b' }}>
          <XCircle className="w-3.5 h-3.5" />
          This decision was rejected.
        </p>
      )}

      <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--app-border)' }}>
        <p className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'var(--app-text-muted)' }}>Financial commitments</p>
        <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
          The money and resources this decision involves. They do not determine who approves it.
        </p>
        <DecisionFinancialCommitments workspaceId={workspaceId} currentUserId={currentUserId} />
      </div>

      <DecisionVersionHistory
        workspaceId={workspaceId}
        refreshKey={`${status}-${lifecycle?.approval_cycle ?? 0}`}
      />
    </section>
  );
}
