import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, MessageSquarePlus, Zap, ClipboardCheck, ArrowRight, Activity, Loader2, AlertCircle, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { useUserWorkspaces } from '../hooks/useWorkspaceAccess';
import { useAssuranceDataset } from '../hooks/useAssurance';
import { FLAGS } from '../lib/featureFlags';
import FeatureGuide from '../components/FeatureGuide';

interface OverviewProps {
  onNavigate: (page: string, podId?: string, userId?: string, editMode?: boolean, initialTab?: string) => void;
}

type LifecycleRow = {
  workspace_id: string;
  status: string;
  submitted_at: string | null;
  approver_user_id: string | null;
  approval_cycle: number;
  workspaces: { name: string | null } | Array<{ name: string | null }> | null;
};

const STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  exploring: { label: 'Exploring', color: '#475569', bg: 'rgba(71,85,105,0.08)' },
  in_debate: { label: 'In Debate', color: '#B45309', bg: 'rgba(180,83,9,0.08)' },
  under_review: { label: 'Under Review', color: '#6D28D9', bg: 'rgba(109,40,217,0.08)' },
  committed: { label: 'Committed', color: '#1D4ED8', bg: 'rgba(29,78,216,0.08)' },
  implemented: { label: 'Implemented', color: '#15803D', bg: 'rgba(21,128,61,0.08)' },
  rejected: { label: 'Rejected', color: '#B91C1C', bg: 'rgba(185,28,28,0.08)' },
};

function wsName(row: LifecycleRow): string {
  const ws = row.workspaces;
  const entry = Array.isArray(ws) ? ws[0] : ws;
  return entry?.name?.trim() || 'Untitled decision';
}

export default function Overview({ onNavigate }: OverviewProps) {
  const { user } = useAuth();
  const { workspaces, loading: workspacesLoading, error: workspacesError } = useUserWorkspaces();

  const lifecycles = useQuery({
    queryKey: ['user', user?.id, 'overview-lifecycles'],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('decision_lifecycles')
        .select('workspace_id, status, submitted_at, approver_user_id, approval_cycle, workspaces(name)')
        .order('submitted_at', { ascending: false, nullsFirst: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as LifecycleRow[];
    },
  });

  const authorizedIds = useMemo(() => new Set(workspaces.map(w => w.id)), [workspaces]);

  const visible = useMemo(
    () => (lifecycles.data ?? []).filter(r => authorizedIds.has(r.workspace_id)),
    [lifecycles.data, authorizedIds],
  );

  const needsAttention = useMemo(
    () => visible.filter(r => r.status === 'under_review'),
    [visible],
  );
  const myPendingApprovals = useMemo(
    () => needsAttention.filter(r => r.approver_user_id === user?.id),
    [needsAttention, user?.id],
  );
  const activeDecisions = useMemo(
    () => visible.filter(r => r.status === 'in_debate' || r.status === 'exploring'),
    [visible],
  );
  const recent = useMemo(() => visible.slice(0, 6), [visible]);

  // Verified assurance summary (Phase 5) — same shared calculation as the
  // Decision Assurance page, shown only to organization owners/admins.
  const assurance = useAssuranceDataset();
  const assuranceFindings = assurance.dataset?.findings ?? [];
  const assuranceBlockers = assuranceFindings.filter(f => f.status === 'authorization_blocker').length;
  const assuranceOverdue = assuranceFindings.filter(f => f.status === 'overdue_obligation').length;
  const assuranceExceptions = assuranceFindings.filter(f => f.status === 'confirmed_exception').length;
  const assuranceActionItems = assuranceBlockers + assuranceOverdue + assuranceExceptions;

  const loading = workspacesLoading || (!!user && lifecycles.isPending);
  const loadError = !!workspacesError || lifecycles.isError;
  const primaryWorkspace = workspaces[0];

  const openWarRoom = () => {
    if (primaryWorkspace) onNavigate('workspace-hub', primaryWorkspace.id, undefined, undefined, 'warroom');
    else onNavigate('workspaces');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 gap-2" style={{ color: 'var(--app-text-muted)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="text-sm">Loading your overview…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="panel p-6 flex items-start gap-3" role="alert">
        <AlertCircle className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--negative)' }} />
        <div>
          <p className="text-sm font-semibold">Your overview could not be loaded.</p>
          <p className="text-xs mt-1" style={{ color: 'var(--app-text-muted)' }}>Check your connection and refresh the page.</p>
        </div>
      </div>
    );
  }

  const metrics = [
    { label: 'Pending approvals', value: needsAttention.length, sub: myPendingApprovals.length > 0 ? `${myPendingApprovals.length} waiting for you` : 'None waiting for you', action: () => onNavigate('my-approvals'), icon: ClipboardCheck },
    { label: 'Active decisions', value: activeDecisions.length, sub: 'Exploring or in debate', action: () => onNavigate('decision-ledger'), icon: Activity },
    { label: 'Workspaces', value: workspaces.length, sub: 'Personal and team', action: () => onNavigate('workspaces'), icon: Plus },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 lg:py-8 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-1" style={{ color: 'var(--signal)' }}>Overview</p>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--app-text-primary)' }}>
            Good to see you{user ? '' : ''} — here is where your decisions stand.
          </h1>
          <div className="mt-2 max-w-2xl">
            <FeatureGuide guideId="overview" />
          </div>
          <p className="text-sm mt-1" style={{ color: 'var(--app-text-secondary)' }}>
            Decisions requiring attention, pending approvals and recent activity across your authorized workspaces.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => onNavigate('workspaces')} className="btn-primary text-sm">
            <Plus className="w-4 h-4" />
            New Decision
          </button>
          <button onClick={openWarRoom} className="btn-secondary text-sm">
            <Zap className="w-4 h-4" />
            War Room
          </button>
        </div>
      </header>

      {/* Assurance summary (owners/admins only) */}
      {FLAGS.decisionAssurance && !assurance.loading && !assurance.error && (assurance.dataset?.decisions.length ?? 0) > 0 && (
        <button onClick={() => onNavigate('decision-assurance')} className="card-interactive text-left p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--app-text-muted)' }}>Governance assurance</p>
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--signal-bg)' }}>
              {assuranceActionItems > 0
                ? <ShieldAlert className="w-4 h-4" style={{ color: '#b45309' }} />
                : <ShieldCheck className="w-4 h-4" style={{ color: 'var(--positive, #15803d)' }} />}
            </div>
          </div>
          <p className="text-3xl font-bold mt-2 tracking-tight" style={{ color: 'var(--app-text-primary)' }}>
            {assuranceActionItems === 0 ? 'Clear' : assuranceActionItems}
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--app-text-muted)' }}>
            {assuranceActionItems === 0
              ? `${assurance.dataset?.decisions.length ?? 0} monitored decisions, no open findings`
              : `${assuranceBlockers} blockers · ${assuranceOverdue} overdue · ${assuranceExceptions} exceptions`}
          </p>
        </button>
      )}

      {/* Metrics */}
      <div className={`grid grid-cols-1 ${FLAGS.decisionAssurance ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3`}>
        {metrics.map(m => {
          const Icon = m.icon;
          return (
            <button key={m.label} onClick={m.action} className="card-interactive text-left p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--app-text-muted)' }}>{m.label}</p>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--signal-bg)' }}>
                  <Icon className="w-4 h-4" style={{ color: 'var(--signal)' }} />
                </div>
              </div>
              <p className="text-3xl font-bold mt-2 tracking-tight" style={{ color: 'var(--app-text-primary)' }}>{m.value}</p>
              <p className="text-xs mt-1" style={{ color: 'var(--app-text-muted)' }}>{m.sub}</p>
            </button>
          );
        })}
      </div>

      {/* New decision entry points — existing workflows only */}
      <div className="panel p-5">
        <p className="text-sm font-semibold mb-3" style={{ color: 'var(--app-text-primary)' }}>Start something new</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button onClick={() => onNavigate('workspaces')} className="card-interactive p-4 text-left">
            <MessageSquarePlus className="w-4 h-4 mb-2" style={{ color: 'var(--signal)' }} />
            <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>Register a decision</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-muted)' }}>Create a workspace and record the decision directly.</p>
          </button>
          <button onClick={openWarRoom} className="card-interactive p-4 text-left">
            <Zap className="w-4 h-4 mb-2" style={{ color: 'var(--signal)' }} />
            <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>Open a War Room</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-muted)' }}>Debate with AI agents and synthesize an outcome.</p>
          </button>
          <button onClick={() => onNavigate('decision-map')} className="card-interactive p-4 text-left">
            <Activity className="w-4 h-4 mb-2" style={{ color: 'var(--signal)' }} />
            <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>Quick Analysis</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-muted)' }}>Scan every decision across your workspaces first.</p>
          </button>
        </div>
      </div>

      {/* Attention + recent */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="panel p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>Requires attention</p>
            {needsAttention.length > 0 && (
              <button onClick={() => onNavigate('my-approvals')} className="btn-ghost text-xs">
                My approvals
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {needsAttention.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>No decisions are waiting for approval right now. When a decision is submitted for review, it appears here and in My approvals.</p>
          ) : (
            <ul className="space-y-2">
              {needsAttention.slice(0, 5).map(r => (
                <li key={r.workspace_id}>
                  <button
                    onClick={() => { window.location.hash = `decision-trail/${encodeURIComponent(r.workspace_id)}`; }}
                    className="w-full text-left p-3 rounded-lg transition-colors"
                    style={{ border: '1px solid var(--app-border)' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--app-border-subtle)')}
                    onMouseLeave={e => (e.currentTarget.style.background = '')}
                  >
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--app-text-primary)' }}>{wsName(r)}</p>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-muted)' }}>
                      {r.approver_user_id === user?.id ? 'Waiting for your review' : 'Under review'} · cycle {r.approval_cycle}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel p-5">
          <p className="text-sm font-semibold mb-3" style={{ color: 'var(--app-text-primary)' }}>Recent decision activity</p>
          {recent.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
              No decisions yet. Create your first workspace to register one.
            </p>
          ) : (
            <ul className="space-y-2">
              {recent.map(r => {
                const s = STATUS_LABELS[r.status] ?? { label: r.status, color: '#475569', bg: 'rgba(71,85,105,0.08)' };
                return (
                  <li key={r.workspace_id} className="flex items-center justify-between gap-3 p-3 rounded-lg" style={{ border: '1px solid var(--app-border)' }}>
                    <button
                      onClick={() => onNavigate('workspace-hub', r.workspace_id)}
                      className="min-w-0 text-left"
                    >
                      <p className="text-sm font-medium truncate" style={{ color: 'var(--app-text-primary)' }}>{wsName(r)}</p>
                      {r.submitted_at && (
                        <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-muted)' }}>
                          Submitted {new Date(r.submitted_at).toLocaleDateString()}
                        </p>
                      )}
                    </button>
                    <span className="text-[11px] font-bold px-2 py-1 rounded-full flex-shrink-0" style={{ color: s.color, background: s.bg }}>
                      {s.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
