import { useMemo, useState } from 'react';
import { Search, BookOpen, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import { FEATURE_GUIDES, guideFor } from '../lib/featureGuides';
import FeatureGuide from '../components/FeatureGuide';

interface Props {
  onNavigate: (page: string) => void;
}

/** Guide ids that are not sidebar nav ids get mapped to the surface that
 *  actually hosts them, so no connection link is ever dead. */
const GUIDE_ROUTE_MAP: Record<string, string> = {
  'decision-record': 'decision-ledger',
  ownership: 'organization',
  evidence: 'decision-ledger',
  'governance-policies': 'governance',
  'decision-replay': 'decision-trail',
  'decision-policies': 'governance',
  'decision-governance': 'decision-ledger',
};

function guideRoute(guideId: string): string {
  return GUIDE_ROUTE_MAP[guideId] ?? guideId;
}

export default function HowPoddleWorksPage({ onNavigate }: Props) {
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const guides = useMemo(() => {
    const all = Object.values(FEATURE_GUIDES);
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter(g => {
      const haystack = [g.what, g.why, g.when, g.requires, g.next, ...g.details.how, ...g.details.connects]
        .concat(g.distinguishes?.map(d => `${d.other} ${d.note}`) ?? [])
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [search]);

  return (
    <main className="min-h-screen p-4 sm:p-8 pb-28" style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--signal)' }}>Guide</p>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BookOpen className="w-6 h-6" style={{ color: 'var(--signal)' }} />
            How Poddle Works
          </h1>
          <p className="text-sm max-w-2xl" style={{ color: 'var(--app-text-secondary)', lineHeight: 1.6 }}>
            Every capability in Poddle, in one place: what it does, why it exists, how it works, when to use it,
            and how it connects to everything else. Nothing here is generated on the fly — it is the same
            explanation you find beside each feature.
          </p>
        </header>

        <section className="panel p-5 space-y-2">
          <h2 className="text-sm font-semibold">A five-minute walkthrough</h2>
          <ol className="list-decimal pl-5 space-y-1.5 text-sm" style={{ color: 'var(--app-text-secondary)', lineHeight: 1.6 }}>
            <li>Register a decision in the <strong>Decision Ledger</strong> — this creates its permanent record.</li>
            <li>Deliberate in the <strong>War Room</strong> with AI agents, or register evidence directly on the record.</li>
            <li>Organization <strong>Decision Policies</strong> and <strong>Delegation of Authority</strong> define who may approve what, and up to which limits.</li>
            <li>Submit for approval: designated approvers review, and every action lands on the <strong>Decision Trail</strong>.</li>
            <li>After authorization, <strong>Outcome Intelligence</strong> tracks whether commitments were kept; <strong>Decision Assurance</strong> and <strong>Decision Exposure</strong> watch the whole portfolio.</li>
          </ol>
          <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
            No step depends on another being done by a particular person; ownership, evidence, approval and outcome duties are tracked per decision.
          </p>
        </section>

        <label className="block">
          <span className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>Search the guide</span>
          <span className="relative block mt-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--app-text-secondary)' }} />
            <input
              type="search"
              className="w-full rounded-lg border pl-9 pr-3 py-2 text-sm"
              style={{ background: 'var(--app-bg)', color: 'var(--app-text-primary)', borderColor: 'var(--app-border)' }}
              placeholder="Search capabilities, e.g. authority, evidence, approvals…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Search the How Poddle Works guide"
            />
          </span>
        </label>

        {guides.length === 0 && (
          <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>No capability matches "{search.trim()}".</p>
        )}

        <div className="space-y-2">
          {guides.map(g => {
            const open = openId === g.id;
            return (
              <div key={g.id} className="rounded-xl border" style={{ borderColor: 'var(--app-border)' }}>
                <button
                  type="button"
                  className="w-full text-left p-4 flex items-center justify-between gap-3"
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : g.id)}
                >
                  <span className="text-sm font-semibold capitalize">{g.id.replace(/-/g, ' ')}</span>
                  {open ? <ChevronUp className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--signal)' }} /> : <ChevronDown className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--app-text-secondary)' }} />}
                </button>
                {open && (
                  <div className="px-4 pb-4 space-y-3">
                    <FeatureGuide guideId={g.id} variant="full" onNavigate={id => onNavigate(guideRoute(id))} />
                    <button
                      type="button"
                      className="text-sm font-medium inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--signal)' }}
                      onClick={() => onNavigate(guideRoute(g.id))}
                    >
                      Open {g.id.replace(/-/g, ' ')} <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {(() => {
          const target = guideFor('overview');
          return target ? (
            <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
              {FEATURE_GUIDES ? Object.keys(FEATURE_GUIDES).length : 0} capabilities documented. Start from{' '}
              <button className="underline" style={{ color: 'var(--signal)' }} onClick={() => onNavigate(guideRoute('overview'))}>{target.what}</button>
            </p>
          ) : null;
        })()}
      </div>
    </main>
  );
}
