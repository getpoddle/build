import { useState } from 'react';
import { FileText, Landmark, MessageSquare, ScrollText, ShieldCheck, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useUserWorkspaces } from '../hooks/useWorkspaceAccess';
import FeatureGuide from '../components/FeatureGuide';

const surface = { background: 'var(--app-surface)', borderColor: 'var(--app-border)', color: 'var(--app-text-primary)' };
const muted = { color: 'var(--app-text-secondary)' };
const control = 'rounded-lg border px-3 py-2 text-sm';

interface ReportCardProps {
  icon: React.ReactNode;
  title: string;
  purpose: string;
  format: string;
  action: React.ReactNode;
}

function ReportCard({ icon, title, purpose, format, action }: ReportCardProps) {
  return (
    <section className="rounded-xl border p-5 space-y-2" style={surface}>
      <div className="flex items-start gap-3">
        <span className="flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: 'var(--signal-bg, rgba(13,148,136,0.08))', color: 'var(--signal)' }}>{icon}</span>
        <div className="min-w-0">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm mt-1" style={muted}>{purpose}</p>
        </div>
      </div>
      <p className="text-xs" style={muted}>Format: {format}</p>
      {action}
    </section>
  );
}

/**
 * Report catalogue. Reports are not generated or stored here: each entry
 * reuses an existing generator through a contextual navigation action into
 * the surface where that report is produced (War Room, Decision Record,
 * Decision Trail, Governance Dashboard).
 */
export default function ReportsPage({ onNavigate }: { onNavigate: (page: string, id?: string, userId?: string, editMode?: boolean | string, initialTab?: string) => void }) {
  const { user } = useAuth();
  const { workspaces, loading, error } = useUserWorkspaces();
  const [search, setSearch] = useState('');
  const rows = workspaces.filter(w => w.source !== 'slack' && w.name.toLowerCase().includes(search.toLowerCase()));

  const orgAccess = useQuery({
    queryKey: ['user', user?.id, 'governance-navigation-access'],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from('organization_members').select('organization_id').eq('user_id', user!.id).in('role', ['owner', 'admin']).limit(1);
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },
  });

  const decisionSelector = (label: string, onPick: (id: string) => void) => (
    <div className="space-y-2">
      <label className="block text-sm">
        {label}
        <span className="relative block mt-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--app-text-secondary)' }} />
          <input
            aria-label={`Search decisions for ${label}`}
            placeholder="Search your decisions…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full rounded-lg border pl-9 pr-3 py-2 text-sm"
            style={surface}
          />
        </span>
      </label>
      {error && <p role="alert" className="text-sm">Unable to load decisions.</p>}
      {loading && <p className="text-sm" style={muted}>Loading decisions…</p>}
      {!loading && !error && rows.length === 0 && <p className="text-sm" style={muted}>No matching decisions.</p>}
      {rows.length > 0 && (
        <ul className="divide-y max-h-64 overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--app-border)' }}>
          {rows.slice(0, 50).map(w => (
            <li key={w.id}>
              <button
                onClick={() => onPick(w.id)}
                className="w-full text-left px-3 py-2 text-sm hover:bg-black/5"
                style={{ color: 'var(--app-text-primary)' }}
              >
                <span className="font-medium">{w.name}</span>
                <span className="block text-xs" style={muted}>Opened {new Date(w.created_at || Date.now()).toLocaleDateString()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <main className="min-h-screen p-4 sm:p-8 pb-28" style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}>
      <div className="max-w-5xl mx-auto space-y-5">
        <header>
          <p className="text-xs uppercase tracking-widest" style={muted}>Exports and reports</p>
          <h1 className="text-3xl font-bold mt-2">Reports</h1>
          <p className="mt-2" style={muted}>Every supported report with its purpose and export format. Reports are generated in the place where the underlying data lives — nothing is stored or invented here.</p>
          <div className="mt-2 max-w-2xl"><FeatureGuide guideId="reports" /></div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ReportCard
            icon={<Landmark className="w-4.5 h-4.5" />}
            title="Executive Decision Brief"
            purpose="A board-ready PDF of a War Room session: recommendation, deliberation summary and recorded commitments. Generated inside the decision's War Room."
            format="PDF"
            action={decisionSelector('Choose a decision to open its War Room', id => onNavigate('workspace-hub', id, undefined, undefined, 'warroom'))}
          />
          <ReportCard
            icon={<ScrollText className="w-4.5 h-4.5" />}
            title="Decision Record PDF"
            purpose="The full Decision Record — context, evidence, approvals and versions — exported from the record's own export action."
            format="PDF"
            action={decisionSelector('Choose a decision to open its record', id => onNavigate('decision-record', id))}
          />
          <ReportCard
            icon={<FileText className="w-4.5 h-4.5" />}
            title="Decision Trail PDF"
            purpose="The verifiable decision trail: evidence claims, versions, challenges and interventions, exported from the trail view."
            format="PDF"
            action={decisionSelector('Choose a decision to open its trail', id => onNavigate('decision-trail', id))}
          />
          <ReportCard
            icon={<MessageSquare className="w-4.5 h-4.5" />}
            title="Chat transcript"
            purpose="A transcript of a workspace chat with key decisions highlighted. Exported from the chat panel inside the workspace."
            format="PDF"
            action={decisionSelector('Choose a workspace to open its chat', id => onNavigate('workspace-hub', id, undefined, undefined, 'chat'))}
          />
          <ReportCard
            icon={<ShieldCheck className="w-4.5 h-4.5" />}
            title="Organizational Governance Report"
            purpose="Organization-level decision, evidence and accountability analytics as a formatted PDF. Restricted to organization owners and administrators; generated on the Governance Dashboard."
            format="PDF"
            action={
              orgAccess.isPending ? <p className="text-sm" style={muted}>Checking access…</p>
              : orgAccess.isError ? <p role="alert" className="text-sm">Unable to check organization access.</p>
              : orgAccess.data === true
                ? <button className={control} style={surface} onClick={() => onNavigate('governance')}>Open Governance Dashboard</button>
                : <p className="text-sm" style={muted}>Available to organization owners and administrators. You are not recorded as an owner or admin of an organization.</p>
            }
          />
          <section className="rounded-xl border p-5 space-y-2" style={surface}>
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: 'var(--signal-bg, rgba(13,148,136,0.08))', color: 'var(--signal)' }}><FileText className="w-4.5 h-4.5" /></span>
              <div className="min-w-0">
                <h2 className="font-semibold">Analytical exports</h2>
                <p className="text-sm mt-1" style={muted}>Pattern intelligence panels include their own export and refresh actions, and War Room exports carry the analytical detail for a single session. No other analytical exports are currently supported — unsupported report types are never fabricated.</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
