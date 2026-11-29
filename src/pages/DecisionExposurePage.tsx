import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ExternalLink, Inbox } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { useUserWorkspaces } from '../hooks/useWorkspaceAccess';
import { loadExposureDataset } from '../lib/assurance';
import FeatureGuide from '../components/FeatureGuide';

const muted = { color: 'var(--app-text-secondary)' };
const panel = 'panel p-4 sm:p-6';
const money = (n: number, currency: string) =>
  `${currency} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const ASSESSMENT_LABELS = {
  met: 'Met / exceeded', below: 'Below target', unmeasured: 'Not measured', review: 'Review required',
} as const;

export default function DecisionExposurePage({ onNavigate }: { onNavigate: (page: string, id?: string) => void }) {
  const { user } = useAuth();
  const { workspaces } = useUserWorkspaces();

  // Owner/admin organizations only — exposure is an oversight surface.
  const orgs = useQuery({
    queryKey: ['user', user?.id, 'assurance-orgs'],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', user!.id)
        .in('role', ['owner', 'admin']);
      if (error) throw error;
      return (data ?? []).map((r: { organization_id: string }) => r.organization_id);
    },
  });

  const monitored = useMemo(
    () =>
      workspaces
        .filter(w => w.source !== 'slack' && !!w.decision_status && !!w.organization_id && (orgs.data ?? []).includes(w.organization_id))
        .map(w => ({
          id: w.id, name: w.name, decision_status: w.decision_status,
          decision_category: w.decision_category, organization_id: w.organization_id,
        })),
    [workspaces, orgs.data],
  );

  const lifecycles = useQuery({
    queryKey: ['user', user?.id, 'exposure-lifecycles', monitored.map(m => m.id).sort().join(',')],
    enabled: !!user && monitored.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('decision_lifecycles')
        .select('workspace_id,current_version_id')
        .in('workspace_id', monitored.map(m => m.id));
      if (error) throw error;
      return (data ?? []) as { workspace_id: string; current_version_id: string | null }[];
    },
  });

  const dataset = useQuery({
    queryKey: ['user', user?.id, 'decision-exposure', lifecycles.data?.map(l => `${l.workspace_id}:${l.current_version_id ?? ''}`).join('|')],
    enabled: !!user && !!lifecycles.data,
    queryFn: () => loadExposureDataset(monitored, lifecycles.data ?? []),
  });

  const data = dataset.data ?? null;
  const groups = data?.currencyGroups ?? [];
  const commitments = data?.commitments ?? [];
  const metrics = data?.metrics ?? [];

  const largestPending = useMemo(
    () =>
      commitments
        .filter(c => c.amount != null && c.decisionStatus !== 'approved' && c.decisionStatus !== 'owner_signed_off' && c.decisionStatus !== 'rejected')
        .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
        .slice(0, 5),
    [commitments],
  );

  const belowTarget = metrics.filter(m => m.assessment === 'below');
  const unmeasured = metrics.filter(m => m.assessment === 'unmeasured');

  if (dataset.isPending || lifecycles.isPending) {
    return <div className={panel}><p className="text-sm" style={muted}>Loading exposure data…</p></div>;
  }

  if (dataset.isError) {
    return (
      <div className={panel}>
        <h1 className="text-xl font-semibold mb-2">Decision Exposure</h1>
        <p role="alert" className="text-sm text-red-600 mb-3">Exposure data could not be loaded: {(dataset.error as Error).message}</p>
        <button className="btn-secondary" onClick={() => void dataset.refetch()}><RefreshCw className="w-4 h-4 inline mr-1" />Retry</button>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Decision Exposure</h1>
        <p className="text-sm" style={muted}>
          Financial and outcome exposure for decisions in organizations you own or administer, built only from
          recorded commitments and measurements. Amounts are grouped per currency and are never converted or mixed;
          pending, authorized and rejected commitments are always reported separately. Missing values are shown as
          unavailable, never estimated.
        </p>
        <div className="mt-2 max-w-2xl"><FeatureGuide guideId="decision-exposure" /></div>
      </header>

      <section className="space-y-3">
        <h2 className="font-semibold">Financial exposure by currency</h2>
        {groups.length === 0 ? (
          <p className="text-sm" style={muted}>No recorded financial commitments in the monitored decisions.</p>
        ) : (
          <div className="overflow-x-auto border rounded-xl" style={{ borderColor: 'var(--app-border)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs" style={muted}>
                  <th className="px-4 py-2">Currency</th>
                  <th className="px-4 py-2">Pending (not yet authorized)</th>
                  <th className="px-4 py-2">Authorized</th>
                  <th className="px-4 py-2">Rejected decisions</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(g => (
                  <tr key={g.currency} className="border-t" style={{ borderColor: 'var(--app-border)' }}>
                    <td className="px-4 py-2 font-medium">{g.currency}</td>
                    <td className="px-4 py-2">{money(g.pendingAmount, g.currency)} <span style={muted}>({g.pendingCount})</span></td>
                    <td className="px-4 py-2">{money(g.authorizedAmount, g.currency)} <span style={muted}>({g.authorizedCount})</span></td>
                    <td className="px-4 py-2">{g.blockedCount > 0 ? `${money(g.blockedAmount, g.currency)} (${g.blockedCount})` : <span style={muted}>None</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs" style={muted}>
          Pending = recorded on decisions still in draft or under review. Authorized = approved or owner-signed-off.
          Rejected decisions are listed separately and are not part of either total. Currencies are never combined.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Largest pending commitments</h2>
        {largestPending.length === 0 ? (
          <p className="text-sm" style={muted}>No pending commitments with a recorded amount.</p>
        ) : (
          <div className="overflow-x-auto border rounded-xl" style={{ borderColor: 'var(--app-border)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs" style={muted}>
                  <th className="px-4 py-2">Decision</th>
                  <th className="px-4 py-2">Description</th>
                  <th className="px-4 py-2">Amount</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {largestPending.map(c => (
                  <tr key={c.id} className="border-t" style={{ borderColor: 'var(--app-border)' }}>
                    <td className="px-4 py-2 font-medium">{c.decisionName}</td>
                    <td className="px-4 py-2 break-words">{c.description}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{c.amount != null ? money(c.amount, c.currency) : 'Unavailable'}</td>
                    <td className="px-4 py-2" style={muted}>{c.decisionStatus.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2">
                      <button className="text-teal-600 hover:underline inline-flex items-center gap-1" onClick={() => onNavigate('decision-record', c.workspaceId)}>
                        Open <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid sm:grid-cols-2 gap-3">
        <div className="border rounded-xl p-4" style={{ borderColor: 'var(--app-border)' }}>
          <div className="text-2xl font-semibold text-amber-600">{belowTarget.length}</div>
          <div className="text-xs" style={muted}>Measured metrics currently below their authorized target</div>
        </div>
        <div className="border rounded-xl p-4" style={{ borderColor: 'var(--app-border)' }}>
          <div className="text-2xl font-semibold">{unmeasured.length}</div>
          <div className="text-xs" style={muted}>Committed metrics with no recorded measurement yet</div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Outcome exposure</h2>
        <p className="text-xs" style={muted}>
          Each committed metric is assessed against its latest recorded measurement using the same rules as the
          decision record — direction-aware targets, target ranges, milestones and qualitative metrics are all
          handled by their own rules. There is deliberately no single combined score.
        </p>
        {metrics.length === 0 ? (
          <div className="border rounded-xl p-8 text-center" style={{ borderColor: 'var(--app-border)' }}>
            <Inbox className="w-10 h-10 mx-auto mb-3" style={muted} />
            <p className="font-medium">No outcome commitments to assess</p>
            <p className="text-sm mt-1" style={muted}>
              Outcome commitments are defined on a decision record's Outcomes tab while it is a draft. Once decisions are authorized, their committed metrics and review dates appear here with each one's latest recorded assessment.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border rounded-xl" style={{ borderColor: 'var(--app-border)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs" style={muted}>
                  <th className="px-4 py-2">Decision</th>
                  <th className="px-4 py-2">Metric</th>
                  <th className="px-4 py-2">Assessment</th>
                  <th className="px-4 py-2">Detail</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {metrics.map((m, i) => (
                  <tr key={`${m.decisionId}:${m.metric.metric_id}:${i}`} className="border-t" style={{ borderColor: 'var(--app-border)' }}>
                    <td className="px-4 py-2 font-medium">{m.decisionName}</td>
                    <td className="px-4 py-2">{m.metric.name}</td>
                    <td className={`px-4 py-2 ${m.assessment === 'met' ? 'text-teal-600 font-medium' : m.assessment === 'below' ? 'text-amber-600 font-medium' : ''}`}>
                      {ASSESSMENT_LABELS[m.assessment]}
                    </td>
                    <td className="px-4 py-2 break-words" style={muted}>{m.detail}</td>
                    <td className="px-4 py-2">
                      <button className="text-teal-600 hover:underline inline-flex items-center gap-1" onClick={() => onNavigate('decision-record', m.decisionId)}>
                        Open <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs" style={muted}>
          "Below target" means a recorded measurement missed the authorized target. "Not measured" means no result
          exists yet — missing data is never counted as underperformance.
        </p>
      </section>
    </div>
  );
}
