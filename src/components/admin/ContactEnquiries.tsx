import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { Mail, RefreshCw, Save, ChevronDown, AlertTriangle, Search, Inbox } from 'lucide-react';

type ContactStatus = 'new' | 'in_progress' | 'resolved' | 'failed' | 'pending' | 'sent';

const STATUS_OPTIONS: { value: ContactStatus; label: string; color: string; bg: string }[] = [
  { value: 'new', label: 'New', color: '#2563eb', bg: 'rgba(37,99,235,0.08)' },
  { value: 'in_progress', label: 'In Progress', color: '#b45309', bg: 'rgba(180,83,9,0.10)' },
  { value: 'resolved', label: 'Resolved', color: '#15803d', bg: 'rgba(22,163,74,0.10)' },
  { value: 'failed', label: 'Delivery Failed', color: '#dc2626', bg: 'rgba(239,68,68,0.08)' },
  { value: 'pending', label: 'Pending (legacy)', color: '#64748b', bg: 'rgba(100,116,139,0.10)' },
  { value: 'sent', label: 'Sent (legacy)', color: '#0e7490', bg: 'rgba(14,116,144,0.08)' },
];

const STATUS_STYLES = Object.fromEntries(
  STATUS_OPTIONS.map(s => [s.value, { color: s.color, background: s.bg }])
) as Record<ContactStatus, { color: string; background: string }>;

const CATEGORY_LABELS: Record<string, string> = {
  general: 'General Enquiries',
  enterprise_sales: 'Enterprise Sales',
  partnerships: 'Strategic Partnerships',
  technical_support: 'Technical Support',
  billing_licensing: 'Billing and Licensing',
  security_compliance: 'Security and Compliance',
  media_press: 'Media and Press',
  other: 'Other',
};

interface ContactEnquiry {
  id: string;
  email: string;
  message: string;
  full_name: string | null;
  company_name: string | null;
  job_title: string | null;
  category: string | null;
  subject: string | null;
  status: ContactStatus;
  internal_notes: string | null;
  assigned_owner: string | null;
  follow_up_date: string | null;
  created_at: string;
}

interface AdminOption {
  id: string;
  email: string;
}

interface Draft {
  status: ContactStatus;
  internal_notes: string;
  assigned_owner: string;
  follow_up_date: string;
}

type StatusFilter = 'new' | 'open' | 'all';

export default function ContactEnquiries() {
  const [enquiries, setEnquiries] = useState<ContactEnquiry[]>([]);
  const [admins, setAdmins] = useState<AdminOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const loadEnquiries = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [enqRes, adminRes] = await Promise.all([
        supabase.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('admins').select('id, email').order('email'),
      ]);
      if (enqRes.error) throw enqRes.error;
      setEnquiries((enqRes.data ?? []) as ContactEnquiry[]);
      if (!adminRes.error) setAdmins((adminRes.data ?? []) as AdminOption[]);
      setDrafts({});
    } catch {
      setLoadError('Could not load contact enquiries. Please refresh to try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadEnquiries(); }, [loadEnquiries]);

  function draftFor(enq: ContactEnquiry): Draft {
    return drafts[enq.id] ?? {
      status: enq.status,
      internal_notes: enq.internal_notes ?? '',
      assigned_owner: enq.assigned_owner ?? '',
      follow_up_date: enq.follow_up_date ?? '',
    };
  }

  function updateDraft(id: string, patch: Partial<Draft>) {
    const enq = enquiries.find(e => e.id === id);
    if (!enq) return;
    setDrafts(prev => ({ ...prev, [id]: { ...draftFor(enq), ...patch } }));
  }

  async function saveEnquiry(enq: ContactEnquiry) {
    const draft = draftFor(enq);
    setSavingId(enq.id);
    setSaveError(null);
    try {
      const { error } = await supabase
        .from('contact_messages')
        .update({
          status: draft.status,
          internal_notes: draft.internal_notes.trim() || null,
          assigned_owner: draft.assigned_owner || null,
          follow_up_date: draft.follow_up_date || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', enq.id);
      if (error) throw error;
      setEnquiries(prev => prev.map(e => e.id === enq.id ? { ...e, ...draft, internal_notes: draft.internal_notes.trim() || null } : e));
      setSavedId(enq.id);
      setTimeout(() => setSavedId(null), 2000);
    } catch {
      setSaveError('Could not save changes. Please try again.');
    } finally {
      setSavingId(null);
    }
  }

  const visible = enquiries.filter(enq => {
    if (statusFilter === 'new' && enq.status !== 'new') return false;
    if (statusFilter === 'open' && ['resolved', 'sent'].includes(enq.status)) return false;
    if (categoryFilter !== 'all' && (enq.category ?? 'other') !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const haystack = [enq.full_name, enq.email, enq.company_name, enq.job_title, enq.subject, enq.message]
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const newCount = enquiries.filter(e => e.status === 'new').length;
  const overdueCount = enquiries.filter(e =>
    e.follow_up_date && new Date(e.follow_up_date) < new Date(new Date().toDateString()) && e.status !== 'resolved'
  ).length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'rgba(37,99,235,0.08)' }}>
              <Inbox className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Contact Enquiries</h3>
              <p className="text-sm text-slate-500">Contact Us form submissions — platform admins only</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search name, email, company, subject…"
                className="pl-8 pr-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as StatusFilter)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="new">New ({newCount})</option>
              <option value="open">Open</option>
              <option value="all">All</option>
            </select>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">All categories</option>
              {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button
              onClick={loadEnquiries}
              className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {overdueCount > 0 && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg mb-4 text-sm" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)' }}>
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <span className="text-amber-800">{overdueCount} enquiry{overdueCount === 1 ? '' : 'ies'} past its follow-up date.</span>
          </div>
        )}

        {saveError && <p className="text-sm text-red-600 mb-4">{saveError}</p>}

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600 text-center py-8">{loadError}</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">No enquiries in this view.</p>
        ) : (
          <div className="space-y-4">
            {visible.map(enq => {
              const draft = draftFor(enq);
              const statusStyle = STATUS_STYLES[draft.status] ?? STATUS_STYLES.new;
              const statusLabel = STATUS_OPTIONS.find(s => s.value === draft.status)?.label ?? draft.status;
              const owner = admins.find(a => a.id === (draft.assigned_owner || enq.assigned_owner));
              const isExpanded = expandedId === enq.id;
              const isOverdue = !!(enq.follow_up_date && new Date(enq.follow_up_date) < new Date(new Date().toDateString()) && enq.status !== 'resolved');
              return (
                <div key={enq.id} className="rounded-xl p-4" style={{ border: isOverdue ? '1px solid rgba(245,158,11,0.4)' : '1px solid rgba(15,23,42,0.08)', background: '#fafafa' }}>
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <button onClick={() => setExpandedId(isExpanded ? null : enq.id)} className="text-left w-full">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="font-bold text-slate-900 text-sm">{enq.full_name || enq.email}</span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={statusStyle}>{statusLabel}</span>
                          {enq.category && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {CATEGORY_LABELS[enq.category] ?? enq.category}
                            </span>
                          )}
                          {isOverdue && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: 'rgba(245,158,11,0.15)', color: '#b45309' }}>
                              Follow-up overdue
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">
                          {enq.company_name ? `${enq.company_name}${enq.job_title ? ` · ${enq.job_title}` : ''} · ` : ''}{enq.email}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {enq.subject ? `“${enq.subject}” · ` : ''}submitted {new Date(enq.created_at).toLocaleDateString()}
                          {owner ? ` · owner ${owner.email}` : ''}
                        </p>
                      </button>
                    </div>
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : enq.id)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                      title={isExpanded ? 'Collapse' : 'Expand'}
                    >
                      <ChevronDown className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
                      <div className="text-sm">
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Message</p>
                        <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{enq.message}</p>
                      </div>

                      <a
                        href={`mailto:${enq.email}?subject=${encodeURIComponent(`Re: ${enq.subject || 'Your Poddle enquiry'}`)}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Reply to {enq.email}
                      </a>

                      <div className="grid sm:grid-cols-2 gap-3 pt-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Status</label>
                          <select
                            value={draft.status}
                            onChange={e => updateDraft(enq.id, { status: e.target.value as ContactStatus })}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Assigned owner</label>
                          <select
                            value={draft.assigned_owner}
                            onChange={e => updateDraft(enq.id, { assigned_owner: e.target.value })}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">Unassigned</option>
                            {admins.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Follow-up date</label>
                          <input
                            type="date"
                            value={draft.follow_up_date}
                            onChange={e => updateDraft(enq.id, { follow_up_date: e.target.value })}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Internal notes</label>
                          <textarea
                            rows={2}
                            value={draft.internal_notes}
                            onChange={e => updateDraft(enq.id, { internal_notes: e.target.value })}
                            placeholder="Visible to platform admins only"
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => saveEnquiry(enq)}
                          disabled={savingId === enq.id}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-semibold rounded-lg transition-colors"
                        >
                          <Save className="w-4 h-4" />
                          {savingId === enq.id ? 'Saving…' : 'Save'}
                        </button>
                        {savedId === enq.id && <span className="text-xs font-semibold text-emerald-600">Saved</span>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
