import { useRef, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';

type Props = {
  onCreated: (id: string) => void;
  onCancel: () => void;
};
const field = 'mt-1 w-full rounded-lg border border-slate-300 p-2.5';

export default function EnterpriseCustomerRegistration({ onCreated, onCancel }: Props) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [contact, setContact] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (!name.trim() || !email.trim()) {
      setError('Enter the company name and contact email.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError('');
    let id: string;
    try {
      const result = await supabase.from('enterprise_accounts').insert({
        legal_company_name: name.trim(),
        primary_contact_email: email.trim(),
        primary_contact_name: contact.trim() || null,
        status: 'onboarding',
      }).select('id').single();
      if (result.error || !result.data?.id) throw new Error('Registration not confirmed');
      id = result.data.id;
    } catch {
      setError('Company registration could not be confirmed. Refresh and check your customer list before trying again.');
      pending.current = false;
      setSaving(false);
      return;
    }
    // A customer record is not a licence or an authorization to use the API.
    onCreated(id);
  }

  return <form onSubmit={submit} className="space-y-3 rounded-xl border border-violet-200 bg-white p-4">
    <h3 className="font-semibold">Register a company</h3>
    <p className="text-sm text-slate-600">Add a real API customer. A Poddle app account is not required for API-only access.</p>
    <fieldset disabled={saving} className="space-y-3">
      <label className="block text-sm">Legal company name<input className={field} required maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="block text-sm">Contact email<input className={field} required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <label className="block text-sm">Contact name (optional)<input className={field} maxLength={200} value={contact} onChange={e=>setContact(e.target.value)}/></label>
      <p className="text-sm text-slate-600">Next, link the organization, activate its contract and licence, and select its API capabilities. No key or invitation is issued yet.</p>
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{saving?'Registering…':'Register company'}</button>
        <button type="button" onClick={onCancel} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
      </div>
    </fieldset>
  </form>;
}
