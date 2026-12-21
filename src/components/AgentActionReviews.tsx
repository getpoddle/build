import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import OutcomeDisputes from './OutcomeDisputes';

type Verdict = 'approve' | 'reject' | 'escalate';
type Summary = {
  status: string; execution_allowed: false; approval_status: 'not_granted';
  matches_current_inputs: boolean; required_review_count: number;
  eligible_designated_count: number; current_approval_count: number;
  rejection_count: number; escalation_count: number; recorded_review_count: number;
};
type SourceObservation = { status: string; execution_allowed: false; approval_status: 'not_granted'; current_match_count: number; mismatch_count: number; proof_level: 'registered_source_signature' };
const sourceLabels: Record<string,string> = { pending_source_observation:'Awaiting signed source observation', source_match_recorded:'Signed source match recorded', source_mismatch:'Signed source disagrees — execution blocked', observation_expired:'Source observation expired — submit a fresh request', stale:'Source observation historical — submit a fresh request' };
type Item = {
  authorization_id: string; decision_id: string; decision_title: string | null; decision_context: string | null;
  agent_name: string; binding_digest: string; created_at: string;
  proposed_action: { action_code: string; amount_minor: number; currency: string; external_reference: string; action_digest: string };
  policy_binding: { gate_status: string; blockers: Array<{ code: string }> };
  action_verification?: SourceObservation;
  human_review: Summary; own_review: { verdict: Verdict; review_id: string; recorded_at: string } | null;
  can_approve: boolean; can_reject: boolean; can_escalate: boolean;
};
const descriptions: Record<string, string> = {
  pending_review: 'Awaiting designated human reviewers',
  required_reviews_recorded: 'Required recommendations recorded — execution blocked',
  escalation_required: 'Escalation required',
  rejected: 'Human review rejected — execution blocked',
  denied: 'Policy gate denied',
  stale: 'Captured inputs changed — request a new review',
  inactive_credential: 'Agent credential or licence inactive',
};
const labels: Record<Verdict, string> = { approve: 'Recommend approval', reject: 'Reject action', escalate: 'Escalate for resolution' };
const muted = { color: 'var(--app-text-secondary)' };
const field = { background: 'var(--app-surface)', borderColor: 'var(--app-border)', color: 'var(--app-text-primary)' };
const readable = (s: string) => s.replace(/_/g, ' ').toLowerCase();
function isItem(value: unknown): value is Item {
  if (!value || typeof value !== 'object') return false;
  const r = value as Item;
  return typeof r.authorization_id === 'string' && typeof r.binding_digest === 'string' && /^[0-9a-f]{64}$/.test(r.binding_digest)
    && typeof r.agent_name === 'string' && !!r.proposed_action && typeof r.proposed_action.action_code === 'string'
    && typeof r.proposed_action.action_digest === 'string' && Number.isSafeInteger(r.proposed_action.amount_minor)
    && !!r.policy_binding && Array.isArray(r.policy_binding.blockers)
    && r.human_review?.execution_allowed === false && r.human_review.approval_status === 'not_granted'
    && typeof r.human_review.matches_current_inputs === 'boolean'
    && (!r.action_verification || (r.action_verification.execution_allowed === false && r.action_verification.approval_status === 'not_granted' && r.action_verification.proof_level === 'registered_source_signature' && Object.prototype.hasOwnProperty.call(sourceLabels,r.action_verification.status)))
    && typeof r.can_approve === 'boolean' && typeof r.can_reject === 'boolean' && typeof r.can_escalate === 'boolean';
}

// Collapsed by default so customers without the release flag do not make a
// background request or see an unavailable notice on the existing app pages.
export default function AgentActionReviews({ userId, organizationId }: { userId: string; organizationId?: string }) {
  const [expanded, setExpanded] = useState(false);
  return <>
  <section className="panel p-4 sm:p-5 space-y-3">
    <div className="flex items-start justify-between gap-3 flex-wrap">
      <div><h2 className="font-semibold">Agent action reviews</h2><p className="text-sm" style={muted}>{organizationId ? 'Review requests and escalations in this organization.' : 'Review actions for which you are a designated human authority.'}</p></div>
      <button type="button" className="btn-secondary" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>{expanded ? 'Hide reviews' : 'View reviews'}</button>
    </div>
    {expanded && <ReviewInbox key={userId + ':' + (organizationId ?? 'mine')} userId={userId} organizationId={organizationId} />}
  </section>
  <OutcomeDisputes userId={userId} organizationId={organizationId} />
  </>;
}
function ReviewInbox({ userId, organizationId }: { userId: string; organizationId?: string }) {
  const query = useQuery({
    queryKey: ['user', userId, 'bound-agent-human-reviews', organizationId ?? 'mine'],
    staleTime: 0, gcTime: 0, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('enterprise-api-human-review', {
        body: { action: 'list', ...(organizationId ? { organization_id: organizationId } : {}) },
      });
      if (error || data?.status !== 'ok' || data?.execution_allowed !== false || !Array.isArray(data.reviews) || !data.reviews.every(isItem)) throw Error('Review inbox unavailable');
      return { reviews: data.reviews as Item[], truncated: data.truncated === true };
    },
  });
  return <div className="space-y-3">
    <p className="text-sm" style={muted}>Recommendations are recorded against the exact captured action and policy inputs. They never authorize business execution. A rejection or escalation cannot be overridden by another recommendation.</p>
    <button className="btn-secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh reviews</button>
    {query.isError ? <p role="alert">Agent action review is unavailable or not enabled for your organization.</p> : query.isPending || query.isFetching ? <p role="status">Loading action reviews…</p> : <>
      {query.data?.truncated && <p className="text-sm" style={muted}>Showing the latest 50 matching requests. Older requests are not shown.</p>}
      {!query.data?.reviews.length ? <p className="text-sm" style={muted}>No matching action reviews.</p> : query.data.reviews.map(item => <ReviewCard key={item.authorization_id + ':' + item.binding_digest} item={item} onChanged={() => void query.refetch()} />)}
    </>}
  </div>;
}
function ReviewCard({ item, onChanged }: { item: Item; onChanged: () => void }) {
  const [verdict, setVerdict] = useState<Verdict | ''>('');
  const [rationale, setRationale] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recorded, setRecorded] = useState(false);
  const s = item.human_review;
  const options = (['approve', 'reject', 'escalate'] as const).filter(v => s.matches_current_inputs && s.status !== 'inactive_credential' && (v === 'approve' ? item.action_verification?.status !== 'source_mismatch' && item.can_approve && ['pending_review', 'escalation_required'].includes(s.status) : v === 'reject' ? item.can_reject && s.status !== 'denied' : item.can_escalate));
  const ready = !busy && !recorded && !error && !!verdict && options.includes(verdict) && !!rationale.trim() && rationale.trim().length <= 2000;
  async function submit() {
    if (!ready) return;
    setBusy(true);setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('enterprise-api-human-review', {
        body: { action: 'record', authorization_id: item.authorization_id, binding_digest: item.binding_digest, verdict, rationale: rationale.trim() },
      });
      if (invokeError || data?.status !== 'recorded' || data.execution_allowed !== false || data.human_review?.execution_allowed !== false) throw Error('Receipt not confirmed');
      setRecorded(true);setRationale('');setVerdict('');onChanged();
    } catch { setError('Review was not confirmed. Refresh the inbox before retrying; the request may have changed or a receipt may already exist.'); }
    finally { setBusy(false); }
  }
  return <article className="rounded-xl border p-4 space-y-3 min-w-0" style={field} aria-label={item.decision_title ?? 'Agent action'}>
    <div className="flex flex-wrap gap-2 justify-between items-start">
      <div className="min-w-0"><h3 className="font-semibold break-words">{item.decision_title || 'Untitled decision'}</h3><p className="text-sm break-words" style={muted}>{item.agent_name}</p></div>
      <span className="text-xs font-semibold rounded-full px-3 py-1 bg-amber-50 text-amber-900">{descriptions[s.status] ?? 'Review status unavailable'}</span>
    </div>
    {item.decision_context && <p className="text-sm whitespace-pre-wrap break-words">{item.decision_context}</p>}
    <dl className="grid gap-3 sm:grid-cols-2 text-sm">
      <div><dt style={muted}>Proposed action</dt><dd className="break-all font-medium">{item.proposed_action.action_code}</dd></div>
      <div><dt style={muted}>Reported amount (minor units)</dt><dd>{item.proposed_action.amount_minor.toLocaleString()} {item.proposed_action.currency}</dd></div>
      <div><dt style={muted}>Current recommendations</dt><dd>{s.current_approval_count} of {s.required_review_count} required</dd></div>
      <div><dt style={muted}>Eligible designated reviewers</dt><dd>{s.eligible_designated_count}</dd></div>
      <div><dt style={muted}>Rejections / escalations</dt><dd>{s.rejection_count} / {s.escalation_count}</dd></div>
      <div><dt style={muted}>Input status</dt><dd>{s.matches_current_inputs ? 'Matches captured inputs at retrieval' : 'Historical or unavailable — a fresh request is required'}</dd></div>
    </dl>
    {item.action_verification && <div className="rounded-lg border p-3 space-y-1" style={field}>
      <h4 className="text-sm font-semibold">External action source</h4>
      <p className="text-sm" role="status">{sourceLabels[item.action_verification.status] ?? 'Source status unavailable'}</p>
      <p className="text-sm" style={muted}>{item.action_verification.current_match_count} current match(es) · {item.action_verification.mismatch_count} mismatch(es). A source signature confirms the registered key signed the observation, not that the source is trustworthy.</p>
    </div>}
    <details className="text-sm" open>
      <summary className="font-medium cursor-pointer">Exact captured request</summary>
      <dl className="mt-2 space-y-2 break-all">
        <div><dt style={muted}>External reference (reported)</dt><dd>{item.proposed_action.external_reference}</dd></div>
        <div><dt style={muted}>Action payload digest (reported)</dt><dd className="font-mono text-xs">{item.proposed_action.action_digest}</dd></div>
        <div><dt style={muted}>Policy input digest</dt><dd className="font-mono text-xs">{item.binding_digest}</dd></div>
        <div><dt style={muted}>Authorization ID</dt><dd className="font-mono text-xs">{item.authorization_id}</dd></div>
      </dl>
      <p className="text-xs mt-2" style={muted}>The external action and source evidence have not been independently proven by Poddle.</p>
    </details>
    {item.policy_binding.blockers.length > 0 && <div className="rounded-lg border p-3" style={field}><h4 className="text-sm font-semibold">Captured requirements</h4><ul className="text-sm list-disc pl-5 mt-1 space-y-1">{item.policy_binding.blockers.map((b,i) => <li key={i}>{readable(b.code)}</li>)}</ul></div>}
    {item.own_review ? <p className="text-sm" role="status">Your immutable receipt: {labels[item.own_review.verdict]}. No execution permission.</p> : recorded ? <p role="status">Review receipt recorded. Execution remains blocked.</p> : options.length > 0 ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <label className="block text-sm">Your recommendation<select aria-label="Your recommendation" disabled={busy} className="block w-full mt-1 rounded-lg border p-2" style={field} value={verdict} onChange={e => setVerdict(e.target.value as Verdict | '')}><option value="">Select a verdict</option>{options.map(v => <option key={v} value={v}>{labels[v]}</option>)}</select></label>
      <label className="block text-sm">Rationale<textarea disabled={busy} maxLength={2000} rows={3} className="block w-full mt-1 rounded-lg border p-2" style={field} value={rationale} onChange={e => setRationale(e.target.value)} placeholder="Explain your independent assessment." /></label>
      <button className="btn-primary" type="submit" disabled={!ready}>{busy ? 'Recording…' : 'Record review'}</button>
      {error && <p role="alert" className="text-sm">{error}</p>}
    </form> : <p className="text-sm" style={muted}>No review action is available to you for these captured inputs.</p>}
  </article>;
}
