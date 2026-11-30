import { useState } from 'react';
import { CheckCircle, Shield, Bot, BarChart2, Lock, Mail, Send, Check, AlertCircle, Loader2, ArrowRight, Building2, FileText, Scale, Users, GitBranch, Activity, Fingerprint, Layers, ClipboardCheck, TrendingUp, Network, Landmark } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PricingProps {
  onNavigate: (page: string) => void;
}

const ORGANIZATION_SIZES = ['1-10', '11-50', '51-200', '201-1000', '1001-5000', '5000+'];
const TIMELINES = [
  { value: 'immediate', label: 'Immediate (within a month)' },
  { value: '1-month', label: '1–3 months' },
  { value: 'quarter', label: 'This quarter' },
  { value: 'exploring', label: 'Still exploring' },
];

export default function Pricing({ onNavigate }: PricingProps) {
  const [form, setForm] = useState({
    full_name: '',
    work_email: '',
    company_name: '',
    job_title: '',
    organization_size: '',
    country: '',
    estimated_users: '',
    primary_use_case: '',
    governance_requirements: '',
    implementation_timeline: '',
    additional_info: '',
    company_website: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(field: keyof typeof form, value: string) {
    setForm(prev => ({ ...prev, [field]: value }));
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setError(null);
    if (!form.full_name.trim() || !form.work_email.trim() || !form.company_name.trim()) {
      setError('Please fill in your name, work email, and company name.');
      return;
    }
    if (!form.organization_size || !form.country.trim() || !form.estimated_users.trim() || !form.primary_use_case.trim() || !form.implementation_timeline) {
      setError('Please complete all required fields.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.work_email.trim())) {
      setError('Please enter a valid work email address.');
      return;
    }
    if (!/^\d+$/.test(form.estimated_users.trim()) || parseInt(form.estimated_users, 10) < 1) {
      setError('Estimated number of users must be a whole number, 1 or more.');
      return;
    }

    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;

      const res = await fetch(`${supabaseUrl}/functions/v1/submit-enterprise-enquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          work_email: form.work_email.trim(),
          user_id: session?.user?.id ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      setSubmitted(true);
    } catch (err) {
      console.error('Enterprise enquiry submission failed:', err);
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again or email support@poddleme.com.');
    } finally {
      setSubmitting(false);
    }
  };

  const capabilities = [
    { icon: Bot, title: 'Multi-agent decision intelligence', desc: 'Specialist AI agents deliberate every consequential decision in a private War Room — surfacing risks, blind spots, and competing perspectives.' },
    { icon: Landmark, title: 'Decision War Room', desc: 'Structured, adversarial deliberation that pressure-tests assumptions before capital and reputation are committed.' },
    { icon: FileText, title: 'Decision Ledger', desc: 'A complete, tamper-evident register of every governed decision your organization has made.' },
    { icon: Scale, title: 'Decision Trail', desc: 'The full deliberation, evidence, and approval history behind each outcome — auditable end to end.' },
    { icon: Network, title: 'Decision Map', desc: 'Cross-organizational visibility of decisions, dependencies, and ownership.' },
    { icon: Fingerprint, title: 'Evidence Register & verification', desc: 'Version-fingerprinted evidence with provenance and integrity guarantees.' },
    { icon: Users, title: 'Decision Ownership', desc: 'Named accountability for every decision — no orphaned or unowned calls.' },
    { icon: ClipboardCheck, title: 'Enterprise approval policies & workflows', desc: 'Multi-approver authorization, thresholds, and delegation governed by policy — enforced server-side.' },
    { icon: Layers, title: 'Decision lifecycle governance', desc: 'Draft, review, authorize, execute, and archive — each transition audited and version-bound.' },
    { icon: GitBranch, title: 'Decision versioning & replay', desc: 'Approvals bind to exact decision versions; replay any record as it stood when authorized.' },
    { icon: TrendingUp, title: 'Outcome Intelligence', desc: 'Committed outcomes measured against baselines — underperformance distinguished from unmeasured.' },
    { icon: Activity, title: 'Pattern Intelligence', desc: 'Institutional learning: bias patterns, decision velocity, and recurring themes across the organization.' },
    { icon: Building2, title: 'Organizational controls', desc: 'Organization-level governance, domains, and role-based control surfaces for administrators.' },
    { icon: BarChart2, title: 'Enterprise auditability & reporting', desc: 'Executive briefs, board packs, and governance reports your auditors and regulators can rely on.' },
  ];

  const trustPoints = [
    'Private by design — your deliberation, evidence, and records are never public or used to train models',
    'Server-enforced authorization: only entitled, authorized people can approve or act',
    'Every approval, edit, and lifecycle transition recorded in an append-only audit trail',
    'Deployment, onboarding, and training led jointly with your governance and security teams',
  ];

  const inputClass = 'w-full px-4 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all';

  return (
    <div className="min-h-screen" style={{ background: 'var(--app-bg)' }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">

        {/* Hero */}
        <div className="text-center mb-14">
          <div
            className="inline-flex items-center gap-2 px-3 py-1.5 mb-4"
            style={{ background: 'var(--signal-bg)', border: '1px solid var(--signal)' }}
          >
            <span className="mono-xs font-semibold uppercase tracking-widest text-signal">Enterprise licensing</span>
          </div>
          <h1 className="display-heading text-4xl sm:text-5xl mb-4">Enterprise decision governance, licensed to your organization</h1>
          <p className="text-lg max-w-2xl mx-auto leading-relaxed" style={{ color: 'var(--app-text-secondary)' }}>
            Poddle AI is decision governance and accountability infrastructure for organizations where
            decisions have consequences. Licensing is quoted per organization — tailored to your size,
            governance requirements, and deployment.
          </p>
        </div>

        {/* Single offering */}
        <div className="max-w-4xl mx-auto mb-20">
          <div className="panel p-8 sm:p-10 relative overflow-hidden" style={{ background: 'var(--app-surface)', border: '2px solid var(--signal)' }}>
            <div className="absolute top-6 right-6 badge" style={{ background: 'var(--signal)', color: '#fff' }}>Custom pricing</div>
            <p className="mono-xs font-bold uppercase tracking-widest mb-2" style={{ color: 'var(--signal)' }}>Poddle Enterprise</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3" style={{ color: 'var(--app-text-primary)' }}>
              One enterprise licence. Everything included.
            </h2>
            <p className="text-sm mb-6 max-w-2xl" style={{ color: 'var(--app-text-secondary)' }}>
              Your licence covers your whole organization — governed users, unlimited governed decisions,
              and the full platform below. Pricing is quoted per deployment: it depends on seats, governance
              scope, and implementation requirements, and is agreed directly with our enterprise team.
            </p>
            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-2.5 mb-8">
              {capabilities.slice(0, 8).map(({ title }) => (
                <div key={title} className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--app-text-primary)' }}>
                  <Check className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--signal)' }} />
                  {title}
                </div>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <a href="#enterprise-quote" className="btn-primary inline-flex items-center justify-center gap-2">
                <Mail className="w-4 h-4" />
                Request an Enterprise Quote
              </a>
              <button onClick={() => onNavigate('contact-us')} className="btn-secondary inline-flex items-center justify-center gap-2">
                Book a Demo
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Full capability matrix */}
        <div className="mb-20">
          <h2 className="display-heading text-2xl mb-3 text-center">Everything your licence includes</h2>
          <p className="text-sm text-center max-w-xl mx-auto mb-8" style={{ color: 'var(--app-text-secondary)' }}>
            Enterprise decision governance and accountability infrastructure — every capability governed, auditable, and version-bound.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {capabilities.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="panel p-5">
                <div className="w-9 h-9 flex items-center justify-center mb-3" style={{ background: 'var(--signal-bg)' }}>
                  <Icon className="w-4 h-4" style={{ color: 'var(--signal)' }} />
                </div>
                <h3 className="text-sm font-semibold mb-1.5" style={{ color: 'var(--app-text-primary)' }}>{title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--app-text-muted)' }}>{desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Trust / enterprise posture */}
        <div className="max-w-4xl mx-auto mb-20">
          <div className="panel p-8">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-9 h-9 flex items-center justify-center" style={{ background: 'var(--signal-bg)' }}>
                <Shield className="w-4 h-4" style={{ color: 'var(--signal)' }} />
              </div>
              <h2 className="text-lg font-bold" style={{ color: 'var(--app-text-primary)' }}>Built for enterprise governance and security review</h2>
            </div>
            <ul className="space-y-3">
              {trustPoints.map(point => (
                <li key={point} className="flex items-start gap-2.5 text-sm" style={{ color: 'var(--app-text-primary)' }}>
                  <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: 'var(--signal)' }} />
                  {point}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Quote request form */}
        <div id="enterprise-quote" className="max-w-3xl mx-auto scroll-mt-24">
          <div className="panel p-8 sm:p-10">
            {submitted ? (
              <div className="text-center py-8">
                <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-8 h-8 text-emerald-500" />
                </div>
                <h2 className="text-xl font-semibold text-slate-800 mb-2">Enquiry received</h2>
                <p className="text-slate-500 text-sm max-w-md mx-auto leading-relaxed">
                  Thank you — your enterprise enquiry has reached our licensing team.
                  We will respond to <span className="font-medium text-slate-700">{form.work_email}</span> within
                  one to two business days with next steps and, where appropriate, a tailored quote.
                </p>
                <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
                  <button onClick={() => onNavigate('contact-us')} className="btn-secondary inline-flex items-center justify-center gap-2">
                    Book a Demo in the meantime
                  </button>
                  <button
                    onClick={() => { setSubmitted(false); setForm({ full_name: '', work_email: '', company_name: '', job_title: '', organization_size: '', country: '', estimated_users: '', primary_use_case: '', governance_requirements: '', implementation_timeline: '', additional_info: '', company_website: '' }); }}
                    className="text-sm text-blue-600 hover:text-blue-700 font-medium transition-colors self-center"
                  >
                    Submit another enquiry
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mb-6">
                  <h2 className="text-xl font-bold mb-1" style={{ color: 'var(--app-text-primary)' }}>Request an Enterprise Quote</h2>
                  <p className="text-sm" style={{ color: 'var(--app-text-secondary)' }}>
                    Tell us about your organization and governance requirements. Our licensing team responds within 1–2 business days.
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                  <div className="grid sm:grid-cols-2 gap-5">
                    <div>
                      <label htmlFor="eq-name" className="block text-sm font-medium text-slate-700 mb-1.5">Full name <span className="text-red-500">*</span></label>
                      <input id="eq-name" type="text" required maxLength={120} value={form.full_name} onChange={e => update('full_name', e.target.value)} placeholder="Jane Addo" className={inputClass} autoComplete="name" />
                    </div>
                    <div>
                      <label htmlFor="eq-email" className="block text-sm font-medium text-slate-700 mb-1.5">Work email <span className="text-red-500">*</span></label>
                      <input id="eq-email" type="email" required maxLength={254} value={form.work_email} onChange={e => update('work_email', e.target.value)} placeholder="jane@company.com" className={inputClass} autoComplete="email" />
                    </div>
                    <div>
                      <label htmlFor="eq-company" className="block text-sm font-medium text-slate-700 mb-1.5">Company name <span className="text-red-500">*</span></label>
                      <input id="eq-company" type="text" required maxLength={200} value={form.company_name} onChange={e => update('company_name', e.target.value)} placeholder="Company Ltd." className={inputClass} autoComplete="organization" />
                    </div>
                    <div>
                      <label htmlFor="eq-title" className="block text-sm font-medium text-slate-700 mb-1.5">Job title</label>
                      <input id="eq-title" type="text" maxLength={120} value={form.job_title} onChange={e => update('job_title', e.target.value)} placeholder="Chief of Staff" className={inputClass} autoComplete="organization-title" />
                    </div>
                    <div>
                      <label htmlFor="eq-orgsize" className="block text-sm font-medium text-slate-700 mb-1.5">Organization size <span className="text-red-500">*</span></label>
                      <select id="eq-orgsize" required value={form.organization_size} onChange={e => update('organization_size', e.target.value)} className={inputClass}>
                        <option value="">Select…</option>
                        {ORGANIZATION_SIZES.map(s => <option key={s} value={s}>{s} people</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="eq-country" className="block text-sm font-medium text-slate-700 mb-1.5">Country <span className="text-red-500">*</span></label>
                      <input id="eq-country" type="text" required maxLength={100} value={form.country} onChange={e => update('country', e.target.value)} placeholder="United Kingdom" className={inputClass} autoComplete="country-name" />
                    </div>
                    <div>
                      <label htmlFor="eq-users" className="block text-sm font-medium text-slate-700 mb-1.5">Estimated number of users <span className="text-red-500">*</span></label>
                      <input id="eq-users" type="text" inputMode="numeric" required value={form.estimated_users} onChange={e => update('estimated_users', e.target.value)} placeholder="e.g. 250" className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor="eq-timeline" className="block text-sm font-medium text-slate-700 mb-1.5">Expected implementation timeline <span className="text-red-500">*</span></label>
                      <select id="eq-timeline" required value={form.implementation_timeline} onChange={e => update('implementation_timeline', e.target.value)} className={inputClass}>
                        <option value="">Select…</option>
                        {TIMELINES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="eq-usecase" className="block text-sm font-medium text-slate-700 mb-1.5">Primary use case <span className="text-red-500">*</span></label>
                    <textarea id="eq-usecase" required rows={3} maxLength={2000} value={form.primary_use_case} onChange={e => update('primary_use_case', e.target.value)} placeholder="Which decisions will you govern, and who is accountable for them? e.g. board and executive decisions, investment and M&A, procurement, risk and compliance" className={`${inputClass} resize-none`} />
                  </div>

                  <div>
                    <label htmlFor="eq-governance" className="block text-sm font-medium text-slate-700 mb-1.5">Governance and security requirements</label>
                    <textarea id="eq-governance" rows={3} maxLength={2000} value={form.governance_requirements} onChange={e => update('governance_requirements', e.target.value)} placeholder="e.g. audit and retention requirements, SSO, data residency, approval workflows" className={`${inputClass} resize-none`} />
                  </div>

                  <div>
                    <label htmlFor="eq-additional" className="block text-sm font-medium text-slate-700 mb-1.5">Additional information</label>
                    <textarea id="eq-additional" rows={3} maxLength={2000} value={form.additional_info} onChange={e => update('additional_info', e.target.value)} placeholder="Anything else our licensing team should know" className={`${inputClass} resize-none`} />
                  </div>

                  {/* Honeypot — hidden from humans; bots that fill it are silently rejected */}
                  <div style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' }} aria-hidden="true">
                    <label htmlFor="eq-website">Company website</label>
                    <input id="eq-website" type="text" tabIndex={-1} autoComplete="off" value={form.company_website} onChange={e => update('company_website', e.target.value)} />
                  </div>

                  {error && (
                    <div className="flex items-start gap-2.5 px-4 py-3 bg-red-50 border border-red-100 rounded-lg">
                      <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 py-3 px-6 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-sm rounded-lg transition-all active:scale-[0.99]"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Submitting…
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Request an Enterprise Quote
                      </>
                    )}
                  </button>
                  <p className="text-xs text-center" style={{ color: 'var(--app-text-muted)' }}>
                    Your enquiry is confidential and is used only to prepare your licence proposal.
                    It is never shared outside Poddle's enterprise team.
                  </p>
                </form>
              </>
            )}
          </div>
        </div>

        {/* Pricing FAQ */}
        <div className="max-w-4xl mx-auto mt-20">
          <h2 className="display-heading text-2xl mb-8 text-center">Enterprise licensing questions</h2>
          <div className="grid sm:grid-cols-2 gap-6">
            {[
              { q: 'How is enterprise pricing structured?', a: 'Poddle AI is licensed per organization, not per feature. Your quote is based on the number of governed users, the governance scope, and your implementation requirements. There are no public price lists — every proposal is tailored.' },
              { q: 'What does the licence include?', a: 'One enterprise licence covers your whole organization: the full capability set above, governed users, unlimited governed decisions, enterprise onboarding, and support agreed in your deployment plan.' },
              { q: 'How long does procurement take?', a: 'Most enterprise deployments start within a quarter of first contact. Our team supports security review, governance sign-off, and a phased implementation led jointly with your teams.' },
              { q: 'Can we run a pilot first?', a: 'Yes. Many enterprise customers begin with a scoped pilot in one domain or business unit, then expand organization-wide. Book a demo and tell us what a successful pilot looks like for you.' },
              { q: 'What happens to existing Poddle workspaces and subscriptions?', a: 'Existing customers keep their current access, entitlements, and billing arrangements — nothing changes automatically. If you would like to move to an enterprise licence, contact our sales team and we will scope it with you.' },
              { q: 'How do we get started?', a: 'Submit the quote request above or book a demo. We will arrange a discovery session with your governance and security stakeholders and follow up with a tailored proposal.' },
            ].map(({ q, a }) => (
              <div key={q} className="panel p-5">
                <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--app-text-primary)' }}>{q}</h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--app-text-muted)' }}>{a}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Final CTA */}
        <div className="max-w-4xl mx-auto mt-16 panel p-8 sm:p-12 text-center" style={{ background: 'var(--app-surface-raised)' }}>
          <div className="w-12 h-12 mx-auto mb-4 flex items-center justify-center rounded-lg" style={{ background: 'var(--signal-bg)', border: '1px solid var(--signal)' }}>
            <Lock className="w-6 h-6" style={{ color: 'var(--signal)' }} />
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-3" style={{ color: 'var(--app-text-primary)' }}>Govern decisions before they become liabilities</h2>
          <p className="text-sm mb-7 max-w-md mx-auto" style={{ color: 'var(--app-text-secondary)' }}>
            Join the organizations running Poddle AI as their decision governance and accountability infrastructure.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <a href="#enterprise-quote" className="btn-primary inline-flex items-center justify-center gap-2">
              <Mail className="w-4 h-4" />
              Request an Enterprise Quote
            </a>
            <button onClick={() => onNavigate('contact-us')} className="btn-secondary inline-flex items-center justify-center gap-2">
              Book a Demo
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
