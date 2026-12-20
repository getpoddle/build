import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '../lib/supabase';

type Draft = {decision_id:string;title:string|null;description:string|null;organization_id:string;created_at:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isDraft(x:unknown):x is Draft {
 if(!x||typeof x!=='object')return false;
 const d=x as Draft;
 return typeof d.decision_id==='string'&&uuid.test(d.decision_id)&&typeof d.organization_id==='string'&&uuid.test(d.organization_id)&&(typeof d.title==='string'||d.title===null)&&(typeof d.description==='string'||d.description===null);
}
export default function ApiDecisionHandoff({userId}:{userId:string}){
 const [expanded,setExpanded]=useState(false);
 return <section className="panel p-4 sm:p-5 space-y-3">
   <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">API decision handoff</h2><p className="text-sm" style={{color:'var(--app-text-secondary)'}}>Adopt a draft from your enterprise integration into the human approval workflow.</p></div>
   <button type="button" className="btn-secondary" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide drafts':'View API drafts'}</button></div>
   {expanded&&<DraftInbox key={userId} userId={userId}/>}
 </section>;
}
function DraftInbox({userId}:{userId:string}){
 const query=useQuery({queryKey:['user',userId,'api-decision-handoff'],staleTime:0,gcTime:0,retry:false,queryFn:async()=>{
  const {data,error}=await supabase.rpc('enterprise_api_list_adoptable_decisions',{p_organization:null});
  if(error||data?.status!=='ok'||!Array.isArray(data.decisions)||!data.decisions.every(isDraft))throw Error('Unavailable');
  return {drafts:data.decisions as Draft[],truncated:data.truncated===true};
 }});
 const [receipt,setReceipt]=useState<string|null>(null);
 return <div className="space-y-3">
  <p className="text-sm">Organization administrators may accept custody of an unowned draft. Adoption preserves the original API record and does not approve the decision or authorize execution.</p>
  {receipt&&<div role="status" className="space-y-2"><p>Draft adopted. Continue with the normal decision approval process.</p><a className="btn-secondary inline-flex" href={'#workspace/'+receipt}>Open decision</a></div>}
  <button type="button" className="btn-secondary" disabled={query.isFetching} onClick={()=>void query.refetch()}>Refresh drafts</button>
  {query.isError?<p role="alert">API decision handoff is unavailable or not enabled for your organization.</p>:query.isFetching?<p role="status">Loading API drafts…</p>:<>
   {query.data?.truncated&&<p className="text-sm">Showing the latest 50 eligible drafts.</p>}
   {!query.data?.drafts.length?<p>No eligible unowned API drafts.</p>:query.data.drafts.map(d=><DraftCard key={d.decision_id} draft={d} onAdopted={id=>{setReceipt(id);void query.refetch();}}/>)}
  </>}
 </div>;
}
function DraftCard({draft,onAdopted}:{draft:Draft;onAdopted:(id:string)=>void}){
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const ready=confirmed&&!!reason.trim()&&reason.trim().length<=2000&&!busy&&!error;
 async function adopt(){
  if(!ready)return;
  setBusy(true);
  try{
   const {data,error:rpcError}=await supabase.rpc('enterprise_api_adopt_decision',{p_decision:draft.decision_id,p_reason:reason.trim()});
   if(rpcError||data?.status!=='adopted'||data.decision_id!==draft.decision_id||data.lifecycle_status!=='draft'||data.authorization_status!=='not_evaluated'||data.execution_allowed!==false)throw Error('Not confirmed');
   onAdopted(draft.decision_id);
  }catch{setError('Handoff was not confirmed. Refresh drafts before trying again; another administrator may already have adopted this decision.');}
  finally{setBusy(false);}
 }
 return <article className="rounded-xl border p-4 min-w-0 space-y-3" style={{borderColor:'var(--app-border)'}}>
  <h3 className="font-semibold break-words">{draft.title||'Untitled decision'}</h3>
  {draft.description&&<p className="text-sm break-words whitespace-pre-wrap">{draft.description}</p>}
  <form className="space-y-3" onSubmit={e=>{e.preventDefault();void adopt();}}>
   <label className="block text-sm">Handoff reason<textarea className="block w-full mt-1 rounded-lg border p-2" style={{background:'var(--app-surface)',color:'var(--app-text-primary)',borderColor:'var(--app-border)'}} rows={2} maxLength={2000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I accept responsibility for this draft. It still requires normal approval.</label>
   <button className="btn-primary" type="submit" disabled={!ready}>{busy?'Adopting…':'Adopt draft'}</button>
   {error&&<p role="alert" className="text-sm">{error}</p>}
  </form>
 </article>;
}
