import { useState } from 'react';
import { Mail, MessageSquare, Send, CheckCircle, ArrowLeft, AlertCircle, Calendar, Loader2, ShieldCheck, Clock, Building2, Briefcase, Tag, FileText } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { DEMO_LINK_PROPS } from '../lib/demoBooking';

const ENQUIRY_CATEGORIES = [
  { value: 'general', label: 'General Enquiries' },
  { value: 'enterprise_sales', label: 'Enterprise Sales' },
  { value: 'partnerships', label: 'Strategic Partnerships' },
  { value: 'technical_support', label: 'Technical Support' },
  { value: 'billing_licensing', label: 'Billing and Licensing' },
  { value: 'security_compliance', label: 'Security and Compliance' },
  { value: 'media_press', label: 'Media and Press' },
  { value: 'other', label: 'Other' },
] as const;

type EnquiryCategory = (typeof ENQUIRY_CATEGORIES)[number]['value'];

interface ContactForm {
  full_name: string;
  email: string;
  company_name: string;
  job_title: string;
  category: EnquiryCategory | '';
  subject: string;
  message: string;
  privacy_acknowledged: boolean;
  company_website: string;
}

const EMPTY_FORM: ContactForm = {
  full_name: '',
  email: '',
  company_name: '',
  job_title: '',
  category: '',
  subject: '',
  message: '',
  privacy_acknowledged: false,
  company_website: '',
};

const inputClass = 'w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all';

export default function ContactUs() {
  const [form, setForm] = useState<ContactForm>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof ContactForm>(field: K, value: ContactForm[K]) {
    setForm(prev => ({ ...prev, [field]: value }));
  }

  const validate = (): string | null => {
    if (!form.full_name.trim()) return 'Please enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Please enter a valid email address.';
    if (!form.company_name.trim()) return 'Please enter your company or organization.';
    if (!form.category) return 'Please choose an enquiry category.';
    if (!form.subject.trim()) return 'Please enter a subject.';
    if (form.message.trim().length < 10) return 'Please enter a message (at least 10 characters).';
    if (!form.privacy_acknowledged) return 'Please acknowledge the Privacy Policy to continue.';
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id ?? null;

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

      const res = await fetch(`${supabaseUrl}/functions/v1/send-contact-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseAnonKey}`,
        },
        body: JSON.stringify({
          ...form,
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          company_name: form.company_name.trim(),
          job_title: form.job_title.trim(),
          subject: form.subject.trim(),
          message: form.message.trim(),
          userId,
        }),
      });

      const data = await res.json();

      if (!data.success) {
        throw new Error(data.error || 'Failed to send message');
      }

      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Contact form error:', err);
      setError('Something went wrong. Please try again or email us directly at support@poddleme.com.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4">
      <div className="max-w-2xl mx-auto">
        <a
          href="#"
          onClick={(e) => { e.preventDefault(); window.history.back(); }}
          className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700 mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </a>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="bg-gradient-to-br from-blue-600 to-blue-700 px-8 py-10">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
                <Mail className="w-5 h-5 text-white" />
              </div>
              <h1 className="text-2xl font-bold text-white">Contact Us</h1>
            </div>
            <p className="text-blue-100 text-sm leading-relaxed">
              Questions about Poddle AI, enterprise licensing, partnerships, or support?
              We typically respond within 1–2 business days.
            </p>
            <a
              {...DEMO_LINK_PROPS}
              className="mt-5 inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-3 rounded-lg bg-white text-blue-700 font-semibold text-sm hover:bg-blue-50 transition-colors active:scale-[0.98]"
            >
              <Calendar className="w-4 h-4" />
              Book a Demo
            </a>
            <p className="text-blue-200 text-xs mt-2">30 minutes, no commitment — opens our live scheduling calendar.</p>
          </div>

          <div className="px-8 py-8">
            {submitted ? (
              <div className="text-center py-8">
                <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-8 h-8 text-emerald-500" />
                </div>
                <h2 className="text-xl font-semibold text-slate-800 mb-2">Message Sent</h2>
                <p className="text-slate-500 text-sm max-w-sm mx-auto">
                  Thanks for reaching out! We've received your enquiry and sent a confirmation to <span className="font-medium text-slate-700">{form.email}</span>.
                  We'll get back to you within 1–2 business days.
                </p>
                <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
                  <a
                    {...DEMO_LINK_PROPS}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 text-white font-semibold text-sm hover:bg-blue-700 transition-colors"
                  >
                    <Calendar className="w-4 h-4" />
                    Book a Demo
                  </a>
                  <button
                    onClick={() => { setSubmitted(false); setForm(EMPTY_FORM); }}
                    className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors"
                  >
                    Send another message
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div className="grid sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="ct-name" className="block text-sm font-medium text-slate-700 mb-1.5">Full name <span className="text-red-500">*</span></label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input id="ct-name" type="text" value={form.full_name} onChange={e => update('full_name', e.target.value)} placeholder="Jane Addo" maxLength={120} autoComplete="name" className={inputClass} />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="ct-email" className="block text-sm font-medium text-slate-700 mb-1.5">Email address <span className="text-red-500">*</span></label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input id="ct-email" type="email" value={form.email} onChange={e => update('email', e.target.value)} placeholder="you@company.com" maxLength={254} autoComplete="email" className={inputClass} />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="ct-company" className="block text-sm font-medium text-slate-700 mb-1.5">Company or organization <span className="text-red-500">*</span></label>
                    <div className="relative">
                      <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input id="ct-company" type="text" value={form.company_name} onChange={e => update('company_name', e.target.value)} placeholder="Company Ltd." maxLength={200} autoComplete="organization" className={inputClass} />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="ct-title" className="block text-sm font-medium text-slate-700 mb-1.5">Job title</label>
                    <div className="relative">
                      <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input id="ct-title" type="text" value={form.job_title} onChange={e => update('job_title', e.target.value)} placeholder="Chief of Staff" maxLength={120} autoComplete="organization-title" className={inputClass} />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="ct-category" className="block text-sm font-medium text-slate-700 mb-1.5">Enquiry category <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <select id="ct-category" value={form.category} onChange={e => update('category', e.target.value as EnquiryCategory)} className={inputClass}>
                      <option value="">Select a category…</option>
                      {ENQUIRY_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="ct-subject" className="block text-sm font-medium text-slate-700 mb-1.5">Subject <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <FileText className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input id="ct-subject" type="text" value={form.subject} onChange={e => update('subject', e.target.value)} placeholder="How can we help?" maxLength={200} className={inputClass} />
                  </div>
                </div>

                <div>
                  <label htmlFor="ct-message" className="block text-sm font-medium text-slate-700 mb-1.5">Message <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <MessageSquare className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                    <textarea
                      id="ct-message"
                      value={form.message}
                      onChange={(e) => update('message', e.target.value)}
                      placeholder="Tell us what's on your mind…"
                      maxLength={5000}
                      rows={6}
                      className={`${inputClass} resize-none`}
                    />
                  </div>
                </div>

                {/* Honeypot — hidden from humans; bots that fill it are silently ignored */}
                <div style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' }} aria-hidden="true">
                  <label htmlFor="ct-website">Company website</label>
                  <input id="ct-website" type="text" tabIndex={-1} autoComplete="off" value={form.company_website} onChange={e => update('company_website', e.target.value)} />
                </div>

                <label htmlFor="ct-privacy" className="flex items-start gap-3 text-sm text-slate-600 cursor-pointer select-none">
                  <input
                    id="ct-privacy"
                    type="checkbox"
                    checked={form.privacy_acknowledged}
                    onChange={e => update('privacy_acknowledged', e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 flex-shrink-0"
                  />
                  <span>
                    I have read and accept the{' '}
                    <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-700 underline">
                      Privacy Policy
                    </a>{' '}
                    and consent to Poddle processing my enquiry details in order to respond. <span className="text-red-500">*</span>
                  </span>
                </label>

                {error && (
                  <div className="flex items-start gap-2.5 px-4 py-3 bg-red-50 border border-red-100 rounded-lg">
                    <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                    <p className="text-sm text-red-700">{error}</p>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-6 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-sm rounded-lg transition-all active:scale-[0.98]"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Sending…
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Send Message
                      </>
                    )}
                  </button>
                  <a
                    {...DEMO_LINK_PROPS}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-6 border border-blue-600 text-blue-700 hover:bg-blue-50 font-semibold text-sm rounded-lg transition-colors"
                  >
                    <Calendar className="w-4 h-4" />
                    Book a Demo
                  </a>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-5 pt-2 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Confidential &amp; secure</span>
                  <span className="inline-flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Response in 1–2 business days</span>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
