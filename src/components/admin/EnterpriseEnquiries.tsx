import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { Building2, RefreshCw, Save, ChevronDown, Mail, CalendarClock, CheckCircle, AlertTriangle } from 'lucide-react';

type EnquiryStatus =
  | 'new' | 'contacted' | 'qualified' | 'demo_scheduled' | 'pilot'
  | 'proposal_sent' | 'negotiation' | 'closed_won' | 'closed_lost';

const STATUS_OPTIONS: { value: EnquiryStatus; label: string; color: string; bg: string }[] = [
  { value: 'new', label: 'New', color: '#2563eb', bg: 'rgba(37,99,235,0.08)' },
  { value: 'contacted', label: 'Contacted', color: '#0e7490', bg: 'rgba(14,116,144,0.08)' },
  { value: 'qualified', label: 'Qualified', color: '#7c2d12', bg: 'rgba(124,45,18,0.08)' },
  { value: 'demo_scheduled', label: 'Demo Scheduled', color: '#92400e', bg: 'rgba(245,158,11,0.12)' },
  { value: 'pilot', label: 'Pilot', color: '#6d28d9', bg: 'rgba(109,40,217,0.08)' },
  { value: 'proposal_sent', label: 'Proposal Sent', color: '#1d4ed8', bg: 'rgba(29,78,216,0.08)' },
  { value: 'negotiation', label: 'Negotiation', color: '#b45309', bg: 'rgba(180,83,9,0.10)' },
  { value: 'closed_won', label: 'Closed Won', color: '#15803d', bg: 'rgba(22,163,74,0.10)' },
  { value: 'closed_lost', label: 'Closed Lost', color: '#dc2626', bg: 'rgba(239,68,68,0.08)' },
];

const STATUS_STYLES = Object.fromEntries(
  STATUS_OPTIONS.map(s => [s.value, { color: s.color, background: s.bg }])
) as Record<EnquiryStatus, { color: string; background: string }>;

const TIMELINE_LABELS: Record<string, string> = {
  immediate: 'Immediate (within a month)',
  '1-month': '1–3 months',
  quarter: 'This quarter',
  exploring: 'Still exploring',
};

interface Enquiry {
  id: string;
  full_name: string;
  work_email: string;
  company_name: string;
  job_title: string | null;
  organization_size: string;
  country: string;
  estimated_users: string;
  primary_use_case: string;
  governance_requirements: string | null;
  implementation_timeline: string;
  additional_info: string | null;
  status: EnquiryStatus;
  internal_notes: string | null;
  assigned_owner: string | null;
  follow_up_date: string | null;
  created_at: string;
  updated_at: string;
}

interface AdminOption {
  id: string;
  email: string;
}

export default function EnterpriseEnquiries() {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [admins, setAdmins] = useState<AdminOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'new' | 'open' | 'all'>('open');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Local edits keyed by enquiry id
  const [drafts, setDrafts] = useState<Record<string, { status: EnquiryStatus; internal_notes: string; assigned_owner: string; follow_up_date: string }>>({});

  const loadEnquiries = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [enqRes, adminRes] = await Promise.all([
        supabase.from('enterprise_enquiries').select('*').order('created_at', { ascending: false }),
        supabase.from('admins').select('id, email').order('email'),
      ]);
      if (enqRes.error) throw enqRes.error;
      setEnquiries((enqRes.data ?? []) as Enquiry[]);
      if (!adminRes.error) setAdmins((adminRes.data ?? []) as AdminOption[]);
      setDrafts({});
    } catch {
      setLoadError('Could not load enterprise enquiries. Please refresh to try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadEnquiries(); }, [loadEnquiries]);

  function draftFor(enq: Enquiry) {
    return drafts[enq.id] ?? {
      status: enq.status,
      internal_notes: enq.internal_notes ?? '',
      assigned_owner: enq.assigned_owner ?? '',
      follow_up_date: enq.follow_up_date ?? '',
    };
  }

  function updateDraft(id: string, patch: Partial<{ status: EnquiryStatus; internal_notes: string; assigned_owner: string; follow_up_date: string }>) {
    const enq = enquiries.find(e => e.id === id);
    if (!enq) return;
    setDrafts(prev => ({ ...prev, [id]: { ...draftFor(enq), ...patch } }));
  }

  async function saveEnquiry(enq: Enquiry) {
    const draft = draftFor(enq);
    setSavingId(enq.id);
    setSaveError(null);
    try {
      const { error } = await supabase
        .from('enterprise_enquiries')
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
    if (statusFilter === 'new') return enq.status === 'new';
    if (statusFilter === 'open') return !['closed_won', 'closed_lost'].includes(enq.status);
    return true;
  });

  const newCount = enquiries.filter(e => e.status === 'new').length;
  const overdueCount = enquiries.filter(e => e.follow_up_date && new Date(e.follow_up_date) < new Date(new Date().toDateString()) && !['closed_won', 'closed_lost'].includes(e.status)).length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'rgba(37,99,235,0.08)' }}>
              <Building2 className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Enterprise Enquiries</h3>
              <p className="text-sm text-slate-500">Licensing pipeline — confidential, platform admins only</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
                className="pl-3 pr-8 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="new">New ({newCount})</option>
                <option value="open">Open pipeline</option>
                <option value="all">All</option>
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            </div>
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

        {saveError && (
          <p className="text-sm text-red-600 mb-4">{saveError}</p>
        )}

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
              const isOverdue = !!(enq.follow_up_date && new Date(enq.follow_up_date) < new Date(new Date().toDateString()) && !['closed_won', 'closed_lost'].includes(enq.status));
              return (
                <div key={enq.id} className="rounded-xl p-4" style={{ border: isOverdue ? '1px solid rgba(245,158,11,0.4)' : '1px solid rgba(15,23,42,0.08)', background: '#fafafa' }}>
                  {/* Header row — always visible */}
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <button
                        onClick={() => setExpandedId(isExpanded ? null : enq.id)}
                        className="text-left w-full group"
                      >
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="font-bold text-slate-900 text-sm">{enq.company_name}</span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={statusStyle}>{statusLabel}</span>
                          {enq.status === 'new' && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: 'rgba(37,99,235,0.12)', color: '#2563eb' }}>
                              Awaiting first contact
                            </span>
                          )}
                          {isOverdue && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: 'rgba(245,158,11,0.15)', color: '#b45309' }}>
                              Follow-up overdue
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">
                          {enq.full_name}{enq.job_title ? ` · ${enq.job_title}` : ''} · {enq.work_email}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {enq.organization_size} people · {enq.estimated_users} estimated users · {enq.country} · submitted {new Date(enq.created_at).toLocaleDateString()}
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

                  {/* Expanded detail + pipeline editor */}
                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
                      <div className="grid sm:grid-cols-2 gap-3 text-sm">
                        <div>
                          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Primary use case</p>
                          <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{enq.primary_use_case}</p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Implementation timeline</p>
                          <p className="text-slate-700">{TIMELINE_LABELS[enq.implementation_timeline] ?? enq.implementation_timeline}</p>
                        </div>
                        {enq.governance_requirements && (
                          <div>
                            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Governance &amp; security requirements</p>
                            <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{enq.governance_requirements}</p>
                          </div>
                        )}
                        {enq.additional_info && (
                          <div>
                            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Additional information</p>
                            <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{enq.additional_info}</p>
                          </div>
                        )}
                      </div>

                      <a
                        href={`mailto:${enq.work_email}?subject=${encodeURIComponent(`Poddle Enterprise — ${enq.company_name}`)}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Reply to {enq.work_email}
                      </a>

                      {/* Pipeline editor */}
                      <div className="grid sm:grid-cols-2 gap-3 pt-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Status</label>
                          <select
                            value={draft.status}
                            onChange={e => updateDraft(enq.id, { status: e.target.value as EnquiryStatus })}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Assigned sales owner</label>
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
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">
                            <CalendarClock className="w-3.5 h-3.5" />
                            Follow-up date
                          </label>
                          <input
                            type="date"
                            value={draft.follow_up_date}
                            onChange={e => updateDraft(enq.id, { follow_up_date: e.target.value })}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Internal sales notes</label>
                          <textarea
                            rows={3}
                            maxLength={5000}
                            value={draft.internal_notes}
                            onChange={e => updateDraft(enq.id, { internal_notes: e.target.value })}
                            placeholder="Private notes for the sales team — never shown to the enquirer"
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => saveEnquiry(enq)}
                          disabled={savingId === enq.id}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition-all hover:opacity-90 disabled:opacity-50"
                          style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}
                        >
                          {savingId === enq.id
                            ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />
                            : savedId === enq.id ? <CheckCircle className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                          {savedId === enq.id ? 'Saved' : 'Save pipeline changes'}
                        </button>
                        <span className="text-xs text-slate-400">Last updated {new Date(enq.updated_at).toLocaleString()}</span>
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
