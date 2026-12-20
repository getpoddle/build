import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';

const labels: Record<string,string> = {
  pending_review:'Awaiting designated reviewers', stale:'Evidence or authority changed — new review required',
  authority_unavailable:'Required review authority unavailable', human_disagreement:'Human reviewers disagree',
  human_unresolved:'Reviewers left the outcome unresolved', human_determination_recorded:'Human determination recorded',
};
type Candidate = { receipt_id:string; reporter_kind:'executor'|'signed_source'; outcome:'succeeded'|'failed'|'unknown'; result_digest:string; observed_at:string; source_reference:string };
type Resolution = { status:string; review_digest:string; required_review_count:number; current_review_count:number; historical_review_count:number; eligible_review_count:number; determined_outcome:'succeeded'|'failed'|null; determined_result_digest:string|null; execution_allowed:false; verification_level:'human_determination_only' };
type Item = { permit_id:string; decision_title:string|null; agent_name:string; review_digest:string; candidates:Candidate[]; human_resolution:Resolution; own_review:{selected_receipt_id:string|null;review_id:string}|null; can_review:boolean };
const muted={color:'var(--app-text-secondary)'};
const field={background:'var(--app-surface)',borderColor:'var(--app-border)',color:'var(--app-text-primary)'};
const hash=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
function valid(item:unknown):item is Item {
  if(!item||typeof item!=='object')return false;
  const r=item as Item,s=r.human_resolution;
  return typeof r.permit_id==='string'&&typeof r.agent_name==='string'&&hash(r.review_digest)
    && !!s&&s.execution_allowed===false&&s.verification_level==='human_determination_only'&&s.review_digest===r.review_digest
    && Object.prototype.hasOwnProperty.call(labels,s.status)&&[s.required_review_count,s.current_review_count,s.historical_review_count,s.eligible_review_count].every(n=>Number.isSafeInteger(n)&&n>=0)
    && (s.status==='human_determination_recorded'?['succeeded','failed'].includes(s.determined_outcome??'')&&hash(s.determined_result_digest):s.determined_outcome===null&&s.determined_result_digest===null)
    && Array.isArray(r.candidates)&&r.candidates.every(c=>c&&typeof c.receipt_id==='string'&&['executor','signed_source'].includes(c.reporter_kind)&&['succeeded','failed','unknown'].includes(c.outcome)&&hash(c.result_digest)&&typeof c.source_reference==='string'&&typeof c.observed_at==='string')
    && typeof r.can_review==='boolean'&&(r.own_review===null||typeof r.own_review?.review_id==='string');
}

export default function OutcomeDisputes({userId,organizationId}:{userId:string;organizationId?:string}) {
  const [expanded,setExpanded]=useState(false);
  return <section className="panel p-4 sm:p-5 space-y-3">
    <div className="flex items-start justify-between gap-3 flex-wrap">
      <div><h2 className="font-semibold">Execution outcome disputes</h2><p className="text-sm" style={muted}>Review conflicting execution reports and record a human determination.</p></div>
      <button type="button" className="btn-secondary" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide disputes':'View disputes'}</button>
    </div>
    {expanded&&<Inbox key={userId+':'+(organizationId??'mine')} userId={userId} organizationId={organizationId}/>}
  </section>;
}
function Inbox({userId,organizationId}:{userId:string;organizationId?:string}){
  const q=useQuery({queryKey:['user',userId,'execution-outcome-disputes',organizationId??'mine'],staleTime:0,gcTime:0,retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.functions.invoke('enterprise-api-outcome-review',{body:{action:'list',...(organizationId?{organization_id:organizationId}:{})}});
      if(error||data?.status!=='ok'||data.execution_allowed!==false||!Array.isArray(data.reviews)||!data.reviews.every(valid))throw Error('Disputes unavailable');
      return {items:data.reviews as Item[],truncated:data.truncated===true};
    }
  });
  return <div className="space-y-3">
    <p className="text-sm" style={muted}>Underlying machine reports remain disputed. Human determinations are not independent proof of the outcome and never grant execution authorization.</p>
    <button className="btn-secondary" disabled={q.isFetching} onClick={()=>void q.refetch()}>Refresh disputes</button>
    {q.isError?<p role="alert">Outcome dispute review is unavailable or not enabled for your organization.</p>:q.isFetching||q.isPending?<p role="status">Loading disputes…</p>:<>
      {q.data?.truncated&&<p className="text-sm" style={muted}>Showing the latest 50 matching disputes.</p>}
      {!q.data?.items.length?<p className="text-sm" style={muted}>No matching disputes.</p>:q.data.items.map(i=><DisputeCard key={i.permit_id+':'+i.review_digest} item={i} refresh={()=>void q.refetch()}/>)}
    </>}
  </div>;
}
function DisputeCard({item,refresh}:{item:Item;refresh:()=>void}){
  const [selection,setSelection]=useState(''),[rationale,setRationale]=useState(''),[evidence,setEvidence]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(false),[recorded,setRecorded]=useState(false);
  const s=item.human_resolution,terminal=item.candidates.filter(c=>c.outcome!=='unknown');
  const available=item.can_review&&!item.own_review&&s.status!=='authority_unavailable'&&!recorded;
  const ready=available&&!busy&&!error&&(selection==='unresolved'||terminal.some(c=>c.receipt_id===selection))&&!!rationale.trim()&&rationale.trim().length<=2000&&!!evidence.trim()&&evidence.trim().length<=500;
  async function submit(){
    if(!ready)return;
    setBusy(true);
    try{
      const {data,error:err}=await supabase.functions.invoke('enterprise-api-outcome-review',{body:{action:'record',permit_id:item.permit_id,review_digest:item.review_digest,selected_receipt_id:selection==='unresolved'?null:selection,rationale:rationale.trim(),evidence_reference:evidence.trim()}});
      if(err||data?.status!=='recorded'||data.execution_allowed!==false||data.human_resolution?.execution_allowed!==false||data.human_resolution?.verification_level!=='human_determination_only')throw Error('Unconfirmed');
      setRecorded(true);refresh();
    }catch{setError(true);}finally{setBusy(false);}
  }
  return <article className="rounded-xl border p-4 space-y-3 min-w-0" style={field}>
    <div className="flex justify-between gap-3 flex-wrap"><div><h3 className="font-semibold break-words">{item.decision_title||'Untitled decision'}</h3><p className="text-sm break-words" style={muted}>{item.agent_name}</p></div><span className="text-xs font-semibold rounded-full px-3 py-1 bg-amber-50 text-amber-900">{labels[s.status]}</span></div>
    <p className="text-sm">{s.current_review_count} of {s.required_review_count} current reviews · {s.eligible_review_count} eligible · {s.historical_review_count} historical</p>
    {s.status==='human_determination_recorded'&&<div className="rounded-lg border p-3 break-all" style={field}><p>Human determination: {s.determined_outcome}</p><p className="text-xs font-mono">{s.determined_result_digest}</p></div>}
    <details className="text-sm" open><summary className="font-medium cursor-pointer">Conflicting source receipts</summary>
      <div className="space-y-2 mt-2">{item.candidates.map(c=><div key={c.receipt_id} className="rounded-lg border p-3 break-all" style={field}>
        <p className="font-medium">{c.reporter_kind==='executor'?'Executor report':'Registered signed source'} · {c.outcome}</p>
        <p style={muted}>{c.source_reference} · {c.observed_at}</p>
        <p className="text-xs font-mono">Result digest: {c.result_digest}</p>
        <p className="text-xs font-mono">Receipt: {c.receipt_id}</p>
      </div>)}</div>
      <p className="mt-2 text-xs break-all" style={muted}>Review digest: {item.review_digest}</p>
    </details>
    {item.own_review||recorded?<p role="status">Your immutable outcome review is recorded.</p>:available?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void submit();}}>
      <label className="block text-sm">Your determination<select aria-label="Your determination" className="block w-full mt-1 rounded-lg border p-2" style={field} disabled={busy} value={selection} onChange={e=>setSelection(e.target.value)}>
        <option value="">Select a determination</option>{terminal.map((c,i)=><option key={c.receipt_id} value={c.receipt_id}>{i+1}. {c.outcome} · {c.reporter_kind==='executor'?'executor':'signed source'} · {c.result_digest.slice(0,12)}…</option>)}<option value="unresolved">Leave unresolved</option>
      </select></label>
      <label className="block text-sm">Evidence reference<input className="block w-full mt-1 rounded-lg border p-2" style={field} disabled={busy} maxLength={500} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
      <label className="block text-sm">Review rationale<textarea className="block w-full mt-1 rounded-lg border p-2" style={field} disabled={busy} rows={3} maxLength={2000} value={rationale} onChange={e=>setRationale(e.target.value)}/></label>
      <button type="submit" className="btn-primary" disabled={!ready}>{busy?'Recording…':'Record determination'}</button>
      {error&&<p role="alert">Review not confirmed. Refresh disputes before retrying.</p>}
    </form>:<p className="text-sm" style={muted}>No determination action is available to you for these inputs.</p>}
  </article>;
}
