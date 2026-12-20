import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, Inbox, Send, Building2, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import DecisionApprovalPanel from '../components/DecisionApprovalPanel';
import ApprovalPanelErrorBoundary from '../components/ApprovalPanelErrorBoundary';
import FeatureGuide from '../components/FeatureGuide';
import AgentActionReviews from '../components/AgentActionReviews';
import ApiDecisionHandoff from '../components/ApiDecisionHandoff';

interface LifecycleRow {
  workspace_id: string;
  status: string;
  approver_user_id: string | null;
  submitted_at: string | null;
  decision_note: string | null;
  approval_cycle: number;
  current_version_id: string | null;
}

interface PendingApproval {
  workspace_id: string;
  submitted_at: string | null;
  name: string;
  status: string;
  approval_cycle: number;
  current_version_id: string | null;
  decided_at: string | null;
  outcome: string | null;
}

type WorkspaceEmbed = { name: string | null } | Array<{ name: string | null }> | null;

type SectionKey = 'awaiting' | 'submitted' | 'organization' | 'completed';

const SECTIONS: Array<{ key: SectionKey; label: string; icon: React.ElementType; blurb: string }> = [
  { key: 'awaiting', label: 'Awaiting My Approval', icon: Inbox, blurb: 'Decisions submitted to you for independent review.' },
  { key: 'submitted', label: 'My Submitted Requests', icon: Send, blurb: 'Decisions you put forward that are still under review.' },
  { key: 'organization', label: 'Organization Approvals', icon: Building2, blurb: 'All approval activity in your organization, where your permissions allow.' },
  { key: 'completed', label: 'Completed Approvals', icon: CheckCircle2, blurb: 'Your finished reviews and past submissions.' },
];

function nameOf(embed: WorkspaceEmbed): string {
  const ws = Array.isArray(embed) ? embed[0] : embed;
  return ws?.name?.trim() || 'Untitled decision';
}

export default function MyApprovalsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<PendingApproval[]>([]);
  const [completed, setCompleted] = useState<PendingApproval[]>([]);
  const [orgVisible, setOrgVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setError('');
    // Awaiting: reviews assigned to me and still pending. Submitted: requests
    // I can act on as an authorized owner/admin (panel enforces permission).
    const [awaitingRes, orgRes] = await Promise.all([
      supabase
        .from('decision_lifecycles')
        .select('workspace_id, status, submitted_at, decision_note, approval_cycle, current_version_id, workspaces(name)')
        .eq('status', 'under_review')
        .eq('approver_user_id', user.id)
        .order('submitted_at', { ascending: true }),
      supabase
        .from('decision_lifecycles')
        .select('workspace_id, status, approver_user_id, submitted_at, approval_cycle, current_version_id, workspaces(name)')
        .in('status', ['under_review', 'draft'])
        .order('submitted_at', { ascending: false, nullsFirst: false }),
    ]);
    const firstError = [awaitingRes, orgRes].find(r => r.error)?.error;
    if (firstError) {
      setError('Your approvals could not be loaded. Please try again.');
      setLoading(false);
      return;
    }
    const awaitingRows = (awaitingRes.data ?? []) as Array<LifecycleRow & { workspaces: WorkspaceEmbed }>;
    const orgRows = (orgRes.data ?? []) as Array<LifecycleRow & { workspaces: WorkspaceEmbed; approver_user_id: string | null }>;
    setItems(awaitingRows.map(row => ({
      workspace_id: row.workspace_id,
      submitted_at: row.submitted_at,
      name: nameOf(row.workspaces),
      status: row.status,
      approval_cycle: row.approval_cycle,
      current_version_id: row.current_version_id,
      decided_at: null,
      outcome: null,
    })));
    // Multi-approver cycles assigned to me that are still pending.
    const { data: myMulti, error: multiError } = await supabase
      .from('decision_multi_approvals')
      .select('workspace_id, approval_cycle, outcome, decided_at, workspaces(name)')
      .eq('approver_user_id', user.id)
      .eq('outcome', 'pending');
    if (!multiError && myMulti) {
      const seen = new Set(awaitingRows.map(r => r.workspace_id));
      for (const row of myMulti as Array<{ workspace_id: string; approval_cycle: number; outcome: string; decided_at: string | null; workspaces: WorkspaceEmbed }>) {
        if (seen.has(row.workspace_id)) continue;
        setItems(prev => [...prev, {
          workspace_id: row.workspace_id,
          submitted_at: null,
          name: nameOf(row.workspaces),
          status: 'under_review',
          approval_cycle: row.approval_cycle,
          current_version_id: null,
          decided_at: null,
          outcome: row.outcome,
        }]);
        seen.add(row.workspace_id);
      }
    }
    // Submitted by me: lifecycle rows for decisions currently under review
    // that are not assigned to me. The panel enforces the actual permission on
    // every action; RLS decides which rows are visible at all.
    const submittedRows = orgRows.filter(r => r.status === 'under_review' && !awaitingRows.some(a => a.workspace_id === r.workspace_id));
    // Completed: my decided multi-approver outcomes.
    const { data: decidedMulti, error: decidedError } = await supabase
      .from('decision_multi_approvals')
      .select('workspace_id, approval_cycle, outcome, decided_at, workspaces(name)')
      .eq('approver_user_id', user.id)
      .neq('outcome', 'pending')
      .order('decided_at', { ascending: false })
      .limit(25);
    const completedRows: PendingApproval[] = !decidedError && decidedMulti
      ? (decidedMulti as Array<{ workspace_id: string; approval_cycle: number; outcome: string; decided_at: string | null; workspaces: WorkspaceEmbed }>).map(row => ({
        workspace_id: row.workspace_id,
        submitted_at: row.decided_at,
        name: nameOf(row.workspaces),
        status: 'decided',
        approval_cycle: row.approval_cycle,
        current_version_id: null,
        decided_at: row.decided_at,
        outcome: row.outcome,
      }))
      : [];
    // Organization approvals are only shown when the caller can read other
    // members' lifecycles; RLS decides what orgRows actually contains, so hide
    // the section when it would only ever mirror personal rows.
    setOrgVisible(orgRows.some(r => r.approver_user_id !== user.id));
    setCompleted(completedRows);
    setItems(prev => {
      const submittedItems: PendingApproval[] = submittedRows.map(row => ({
        workspace_id: row.workspace_id,
        submitted_at: row.submitted_at,
        name: nameOf(row.workspaces),
        status: row.status,
        approval_cycle: row.approval_cycle,
        current_version_id: row.current_version_id,
        decided_at: null,
        outcome: null,
      }));
      return [...prev, ...submittedItems.filter(s => !prev.some(p => p.workspace_id === s.workspace_id))];
    });
    setLoading(false);
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  if (!user) return null;

  const awaiting = items.filter(i => i.outcome === 'pending');
  const mySubmitted = items.filter(i => i.outcome === null && !awaiting.some(a => a.workspace_id === i.workspace_id));

  const sectionData: Record<SectionKey, PendingApproval[]> = {
    awaiting,
    submitted: mySubmitted,
    organization: mySubmitted,
    completed,
  };

  const renderCard = (item: PendingApproval, mode: 'active' | 'done') => (
    <article key={`${item.workspace_id}-${item.approval_cycle}`} className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-base font-semibold truncate" style={{ color: 'var(--app-text)' }}>{item.name}</h2>
          <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
            {item.submitted_at
              ? `${mode === 'done' ? 'Decided' : 'Submitted'} ${new Date(item.submitted_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
              : 'Awaiting your review'}
          </p>
        </div>
        <a
          href={`#decision-record/${encodeURIComponent(item.workspace_id)}`}
          className="btn-ghost flex items-center gap-1.5 text-xs"
        >
          Open decision
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
      {mode === 'active'
        ? <ApprovalPanelErrorBoundary resetKey={`${item.workspace_id}-${item.approval_cycle}`}><DecisionApprovalPanel workspaceId={item.workspace_id} currentUserId={user.id} onChanged={() => { void load(); }} /></ApprovalPanelErrorBoundary>
        : <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>Outcome: {item.outcome?.replace('_', ' ') || 'recorded'} · approval cycle {item.approval_cycle}. Full history is on the decision's Authorization tab and Decision Trail.</p>}
    </article>
  );

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight" style={{ color: 'var(--app-text)' }}>My Approvals</h1>
        <p className="text-sm" style={{ color: 'var(--app-text-muted)' }}>Your approval inbox: reviews waiting on you, requests you submitted, and past decisions.</p>
        <div className="mt-2 max-w-2xl"><FeatureGuide guideId="approvals" /></div>
      </header>

      <ApiDecisionHandoff key={user.id} userId={user.id} />
      <AgentActionReviews key={user.id} userId={user.id} />

      {loading && (
        <div className="flex justify-center py-12">
          <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--app-text-muted)' }} />
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-2 p-3 rounded-lg" style={{ background: 'var(--negative-bg)', border: '1px solid var(--negative)' }}>
          <AlertCircle className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--negative)' }} />
          <p className="text-sm font-medium" style={{ color: 'var(--negative)' }}>{error}</p>
        </div>
      )}

      {!loading && SECTIONS.map(({ key, label, icon: Icon, blurb }) => {
        const rows = sectionData[key];
        if (key === 'organization' && !orgVisible) return null;
        return (
          <section key={key} className="space-y-3">
            <div className="flex items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--app-border)' }}>
              <Icon className="w-4 h-4" style={{ color: 'var(--app-text-secondary)' }} />
              <h2 className="text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--app-text-secondary)' }}>{label}</h2>
              <span className="text-xs" style={{ color: 'var(--app-text-muted)' }}>({rows.length})</span>
            </div>
            <p className="text-xs -mt-1" style={{ color: 'var(--app-text-muted)' }}>{blurb}</p>
            {rows.length === 0 && (
              <p className="text-sm" style={{ color: 'var(--app-text-muted)' }}>
                {key === 'awaiting' && 'Nothing is waiting for your review. When a decision owner submits a decision and names you as an approver, it appears here with the full context: the decision record, its evidence, and the policy requirements that apply. Reviews are never timed out automatically — a decision stays with you until you approve, request changes or reject it.'}
                {key === 'submitted' && 'You have no decisions currently under review. Submit a draft decision from its Decision Record to see it here.'}
                {key === 'organization' && 'No other approval activity is visible to you.'}
                {key === 'completed' && 'No completed reviews yet.'}
              </p>
            )}
            {rows.map(item => renderCard(item, key === 'completed' ? 'done' : 'active'))}
          </section>
        );
      })}
    </div>
  );
}
