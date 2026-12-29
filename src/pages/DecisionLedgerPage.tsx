import { useState, useMemo, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import FeatureGuide from '../components/FeatureGuide';
import { useAuth } from '../contexts/AuthContext';
import { useUserWorkspaces } from '../hooks/useWorkspaceAccess';

const origins: Record<string, string> = { openai: 'OpenAI', anthropic: 'Claude / Anthropic', google: 'Gemini / Google', microsoft: 'Microsoft Copilot', internal_ai: 'Internal AI agent', human: 'Human', other: 'Other' };
const statuses: Record<string, string> = { draft: 'Draft', under_review: 'Under review', approved: 'Approved', rejected: 'Rejected', not_recorded: 'Not recorded' };
type MemoryMeta = {
  origin: string | null;
  model: string | null;
  status: string;
  rationale: string | null;
  lastEventAt: string | null;
  lastApprovalAt: string | null;
  planned: boolean;
  measured: boolean;
  reviewed: boolean;
  latestAssessment: string | null;
  category: string | null;
};
const reviewLabels: Record<string,string> = { exceeded:'Exceeded', achieved:'Achieved', partially_achieved:'Partially achieved', not_achieved:'Not achieved', inconclusive:'Inconclusive' };
function memoryQueryFn(ids: string[]) {
 return async (): Promise<Record<string, MemoryMeta>> => {
  const result: Record<string, MemoryMeta> = {};
  for (let i = 0; i < ids.length; i += 100) {
   const batch = ids.slice(i, i + 100);
   const [a,b,c,e,pl,ms,rv] = await Promise.all([
    supabase.from('workspaces').select('id, decision_origin, decision_origin_model, decision_category').in('id', batch),
    supabase.from('decision_lifecycles').select('workspace_id, status').in('workspace_id', batch),
    supabase.from('decision_versions').select('workspace_id, content').in('workspace_id', batch).order('version_number', { ascending: false }),
    supabase.from('decision_events').select('workspace_id, created_at, event_type').in('workspace_id', batch).order('created_at', { ascending: false }),
    supabase.from('decision_outcome_plans').select('workspace_id').in('workspace_id', batch),
    supabase.from('decision_outcome_measurements').select('workspace_id').in('workspace_id', batch),
    supabase.from('decision_outcome_reviews').select('workspace_id, overall_assessment, reviewed_at').in('workspace_id', batch).order('reviewed_at', { ascending: false }),
   ]);
   for (const q of [a,b,c,e,pl,ms,rv]) if (q.error) throw q.error;
   for (const row of a.data || []) result[row.id] = { origin: row.decision_origin, model: row.decision_origin_model, status: 'not_recorded', rationale: null, lastEventAt: null, lastApprovalAt: null, planned: false, measured: false, reviewed: false, latestAssessment: null, category: row.decision_category || null };
   for (const row of b.data || []) if (result[row.workspace_id]) result[row.workspace_id].status = row.status;
   for (const row of c.data || []) {
    const m = result[row.workspace_id]; if (!m) continue;
    if (!m.rationale && row.content && typeof row.content === 'object') {
     const obj = row.content as Record<string, unknown>;
     const direct = typeof obj.rationale === 'string' ? obj.rationale : null;
     const nested = obj.context && typeof obj.context === 'object' && typeof (obj.context as Record<string, unknown>).rationale === 'string' ? (obj.context as Record<string, unknown>).rationale as string : null;
     const found = direct || nested;
     if (found) m.rationale = found.slice(0, 240);
    }
   }
   const approvalEvents = new Set(['approved','approval_completed','authorization_recorded','owner_signoff']);
   for (const row of e.data || []) {
    const m = result[row.workspace_id]; if (!m) continue;
    if (!m.lastEventAt) m.lastEventAt = row.created_at;
    if (!m.lastApprovalAt && approvalEvents.has(row.event_type)) m.lastApprovalAt = row.created_at;
   }
   for (const row of pl.data || []) if (result[row.workspace_id]) result[row.workspace_id].planned = true;
   for (const row of ms.data || []) if (result[row.workspace_id]) result[row.workspace_id].measured = true;
   for (const row of rv.data || []) { const m = result[row.workspace_id]; if (m && !m.reviewed) { m.reviewed = true; m.latestAssessment = row.overall_assessment; } }
  }
  return result;
 };
}
const field = 'w-full rounded-lg border p-3 text-sm';
const fieldStyle = { background: 'var(--app-surface)', color: 'var(--app-text-primary)', borderColor: 'var(--app-border)' };

export default function DecisionLedgerPage({ onNavigate }: { onNavigate: (page: string, id?: string) => void }) {
 const { user, session } = useAuth();
 const client = useQueryClient();
 const { workspaces, loading, error, refetch } = useUserWorkspaces();
 const ids = workspaces.map(w => w.id).sort();
 const metadata = useQuery({
  queryKey: ['user', user?.id, 'decision-ledger', ids], enabled: !!user && !loading && !error,
  queryFn: memoryQueryFn(ids),
 });
 const outcomeCoverage = useQuery({
  queryKey: ['user',user?.id,'ledger-outcome-coverage',ids],
  enabled: !!user && !loading && !error,
  queryFn: async () => {
    const result: Record<string,{planned:boolean; measured:boolean; reviewed:boolean}> = {};
    for (const id of ids) {
      const [p,m,r] = await Promise.all([
        supabase.from('decision_outcome_plans').select('workspace_id').eq('workspace_id',id).limit(1),
        supabase.from('decision_outcome_measurements').select('workspace_id').eq('workspace_id',id).limit(1),
        supabase.from('decision_outcome_reviews').select('workspace_id').eq('workspace_id',id).limit(1),
      ]);
      for (const q of [p,m,r]) if(q.error) throw q.error;
      result[id]={planned:!!p.data?.length,measured:!!m.data?.length,reviewed:!!r.data?.length};
    }
    return result;
  },
 });
 const [outcomeFilter,setOutcomeFilter]=useState('all');
 const [organizationId,setOrganizationId] = useState('');
 const organizations = useQuery({
  queryKey: ['user', user?.id, 'decision-registration-organizations'], enabled: !!user,
  queryFn: async () => {
   const { data, error } = await supabase.from('organizations').select('id, name').order('name');
   if (error) throw error;
   return data || [];
  },
 });
 const [search,setSearch] = useState(''); const [filter,setFilter] = useState('all');
 const [originFilter,setOriginFilter] = useState('all'); const [sortOrder,setSortOrder] = useState('newest');
 const [categoryFilter,setCategoryFilter] = useState('all'); const [reviewFilter,setReviewFilter] = useState('all');
 const [dateFrom,setDateFrom] = useState(''); const [dateTo,setDateTo] = useState('');
 const [show,setShow] = useState(false); const [title,setTitle] = useState('');
 const [origin,setOrigin] = useState('openai'); const [model,setModel] = useState('');
 const [sourceSystem,setSourceSystem]=useState(''); const [externalReference,setExternalReference]=useState(''); const [modelVersion,setModelVersion]=useState(''); const [originalAt,setOriginalAt]=useState('');
 const [description,setDescription] = useState(''); const [busy,setBusy] = useState(false); const [message,setMessage] = useState('');
 const rows = workspaces.filter(w => w.source !== 'slack' && metadata.data?.[w.id]).sort((a,b) => (b.created_at || '').localeCompare(a.created_at || ''));
 const categories = useMemo(() => Array.from(new Set(rows.map(w => metadata.data![w.id].category).filter(Boolean) as string[])).sort(), [rows, metadata.data]);
 const matchesSearch = (w: typeof rows[number], m: MemoryMeta) => `${w.name} ${w.id} ${origins[m.origin || ''] || m.origin || 'Not recorded'} ${m.model || ''} ${w.role} ${m.category || ''} ${m.rationale || ''}`.toLowerCase().includes(search.trim().toLowerCase());
 const relatedOf = (w: typeof rows[number], m: MemoryMeta) => rows.filter(o => o.id !== w.id && !!m.category && metadata.data![o.id].category === m.category).slice(0, 5);
 const visible = rows.filter(w => { const m = metadata.data![w.id]; const o=outcomeCoverage.data?.[w.id]; const inDate = (!dateFrom || (w.created_at || '').slice(0,10) >= dateFrom) && (!dateTo || (w.created_at || '').slice(0,10) <= dateTo); return inDate && (outcomeFilter==='all' || (outcomeCoverage.isSuccess && !!o && (outcomeFilter==='planned'?o.planned:outcomeFilter==='measured'?o.measured:outcomeFilter==='reviewed'?o.reviewed:!o.planned))) && (filter === 'all' || m.status === filter) && (originFilter === 'all' || (originFilter === 'imported' ? !!m.origin && m.origin !== 'human' : (m.origin || 'unknown') === originFilter)) && (categoryFilter === 'all' || m.category === categoryFilter) && (reviewFilter === 'all' || (reviewFilter === 'unreviewed' ? !m.reviewed : m.latestAssessment === reviewFilter)) && matchesSearch(w, m); }).sort((a,b) => sortOrder === 'name' ? a.name.localeCompare(b.name) : sortOrder === 'oldest' ? (a.created_at || '').localeCompare(b.created_at || '') : (b.created_at || '').localeCompare(a.created_at || ''));
 async function register(e: FormEvent) {
  e.preventDefault(); if (busy || !user || !session?.access_token) return;
  if (organizationId && (organizations.isError || !organizations.data?.some(o => o.id === organizationId))) { setMessage('Select an organization you belong to.'); return; }
  setBusy(true); setMessage('');
  try {
   const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-workspace`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ name: title.trim(), description: description.trim(), domain: 'general', plan: 'team', organization_id: organizationId || null, decision_origin: origin, decision_origin_model: origin === 'human' ? null : model.trim() || null, decision_source_system:sourceSystem.trim() || null, decision_external_reference:externalReference.trim() || null, decision_model_version:origin==='human'?null:modelVersion.trim() || null, decision_original_at:originalAt?new Date(originalAt).toISOString():null }) });
   const data = await res.json();
   if (!res.ok || !data.workspace?.id) throw new Error(data.error || 'Registration failed. Check your workspaces before retrying.');
   await Promise.all([client.invalidateQueries({queryKey:['user',user.id,'workspaces']}),client.invalidateQueries({queryKey:['user',user.id,'own-profile-sensitive']}),client.invalidateQueries({queryKey:['user',user.id,'decision-ledger']})]);
   setShow(false); setOrganizationId(''); setTitle(''); setDescription(''); setModel(''); setSourceSystem('');setExternalReference('');setModelVersion('');setOriginalAt(''); onNavigate('decision-record', data.workspace.id);
  } catch (err) { setMessage(err instanceof Error ? err.message : 'Registration failed. Check your workspaces before retrying.'); }
  finally { setBusy(false); }
 }
 return <main className="min-h-screen p-4 sm:p-8 pb-28" style={{background:'var(--app-bg)',color:'var(--app-text-primary)'}}>
  <div className="flex flex-wrap items-center justify-between gap-4 mb-4"><div><h1 className="text-2xl font-bold">Decision Ledger</h1><p style={{color:'var(--app-text-secondary)'}}>Searchable institutional memory of your decisions, regardless of where they originated.</p><div className="mt-2 max-w-2xl"><FeatureGuide guideId="decision-ledger" /></div></div><button className="rounded-lg px-4 py-3 font-semibold" style={{background:'var(--signal)',color:'var(--app-bg)'}} onClick={()=>{setShow(!show);setMessage('');}} disabled={busy}>{show?'Close registration':'+ Register external decision'}</button></div>
  <nav aria-label="Decision lifecycle" className="mb-6 flex flex-wrap items-center gap-1 text-xs rounded-xl border p-3" style={fieldStyle}>
   {['Decision intake','Analysis','Evidence review','Deliberation','Authorization','Decision record','Outcome evaluation','Institutional memory'].map((s,i)=>{
    const current = s === 'Institutional memory';
    return <span key={s} className="flex items-center gap-1">{i>0&&<span aria-hidden="true" style={{color:'var(--app-text-muted)'}}>→</span>}<button type="button" className="rounded-full px-3 py-1" style={{border:'1px solid '+(current?'var(--signal)':'var(--app-border)'),fontWeight:current?700:400,background:current?'var(--app-surface)':'transparent'}} title={current?'You are here — searchable history of decisions, rationale, evidence and outcomes':undefined} onClick={()=>{setSearch(s === 'Decision intake' ? '' : search);}} disabled={!current}>{s}</button></span>;
   })}
  </nav>
  {show && <form onSubmit={register} className="space-y-3 rounded-xl border p-4 mb-6" style={fieldStyle}>
   <h2 className="font-semibold">Register external decision</h2><p className="text-sm">Creates a non-public workspace using your existing plan and trial limits. Source attribution is self-reported, not verified. The recommendation is recorded in the workspace description.</p>
   <label className="block">Decision scope<select className={field} style={fieldStyle} value={organizationId} disabled={busy} onChange={e=>setOrganizationId(e.target.value)}><option value="">Private decision</option>{(organizations.data || []).map(o=><option key={o.id} value={o.id}>{o.name} — Organization</option>)}</select></label>
   {organizations.isPending && <p className="text-sm">Loading organizations…</p>}
   {organizations.isError && <p role="alert" className="text-sm">Unable to load organizations. <button type="button" className="underline" onClick={()=>void organizations.refetch()}>Retry</button></p>}
   {organizationId && <p className="text-sm">Organization governance applies. Organization owners and admins may view workspace information under existing access policies. Affiliation cannot be changed through ordinary workspace updates.</p>}
   <label className="block">Decision title<input className={field} style={fieldStyle} required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} /></label>
   <label className="block">Origin<select className={field} style={fieldStyle} value={origin} onChange={e=>setOrigin(e.target.value)}>{Object.entries(origins).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   {origin !== 'human' && <label className="block">Model or agent (optional)<input className={field} style={fieldStyle} maxLength={200} value={model} onChange={e=>setModel(e.target.value)}/></label>}
   <label className="block">Source system (optional)<input className={field} style={fieldStyle} maxLength={200} value={sourceSystem} onChange={e=>setSourceSystem(e.target.value)}/></label>
   {origin!=='human' && <label className="block">Model version (optional)<input className={field} style={fieldStyle} maxLength={200} value={modelVersion} onChange={e=>setModelVersion(e.target.value)}/></label>}
   <label className="block">External reference (optional)<input className={field} style={fieldStyle} maxLength={500} value={externalReference} onChange={e=>setExternalReference(e.target.value)}/></label>
   <label className="block">Original decision date and time (local, optional)<input type="datetime-local" className={field} style={fieldStyle} value={originalAt} onChange={e=>setOriginalAt(e.target.value)}/></label>
   <label className="block">Recommendation and rationale<textarea className={field} style={fieldStyle} rows={5} required maxLength={20000} value={description} onChange={e=>setDescription(e.target.value)}/></label>
   {message && <p role="alert" style={{color:'var(--negative)'}}>{message}</p>}
   <button type="submit" disabled={busy||!title.trim()||!description.trim()|| (!!organizationId && (organizations.isError || !organizations.data?.some(o=>o.id===organizationId)))} className="rounded-lg border px-4 py-2 disabled:opacity-50">{busy?'Registering…':'Register as draft'}</button>
  </form>}
  <div className="flex flex-wrap gap-3 mb-4"><input aria-label="Search decisions, rationale and categories" placeholder="Search title, rationale, origin, model, role or ID" className={field+' max-w-sm'} style={fieldStyle} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Approval status" className={field+' max-w-xs'} style={fieldStyle} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All approval statuses</option>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><select aria-label="Decision origin" className={field+' max-w-xs'} style={fieldStyle} value={originFilter} onChange={e=>setOriginFilter(e.target.value)}><option value="all">All origins</option><option value="imported">Imported (made outside Poddle)</option><option value="unknown">Not recorded</option>{Object.entries(origins).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><select aria-label="Decision category" className={field+' max-w-xs'} style={fieldStyle} value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="all">All categories</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select><select aria-label="Outcome coverage" className={field+' max-w-xs'} style={fieldStyle} value={outcomeFilter} disabled={!outcomeCoverage.isSuccess} onChange={e=>setOutcomeFilter(e.target.value)}><option value="all">All outcome records</option><option value="planned">Plan recorded</option><option value="measured">Measurement recorded</option><option value="reviewed">Review recorded</option><option value="unplanned">No visible plan</option></select><select aria-label="Outcome assessment" className={field+' max-w-xs'} style={fieldStyle} value={reviewFilter} onChange={e=>setReviewFilter(e.target.value)}><option value="all">All review assessments</option>{Object.entries(reviewLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}<option value="unreviewed">No review recorded</option></select><label className="text-sm" style={fieldStyle}>From<input type="date" aria-label="Registered from" className={field} style={fieldStyle} value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label><label className="text-sm" style={fieldStyle}>To<input type="date" aria-label="Registered to" className={field} style={fieldStyle} value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label><select aria-label="Sort decisions" className={field+' max-w-xs'} style={fieldStyle} value={sortOrder} onChange={e=>setSortOrder(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Title A–Z</option></select><button className="border rounded-lg px-3" onClick={()=>{setSearch('');setFilter('all');setOriginFilter('all');setOutcomeFilter('all');setSortOrder('newest');setCategoryFilter('all');setReviewFilter('all');setDateFrom('');setDateTo('');}}>Reset filters</button><button className="border rounded-lg px-3" onClick={()=>{void refetch();void metadata.refetch();void outcomeCoverage.refetch();}}>Refresh</button></div>
  {error || metadata.error ? <p role="alert">Unable to load the ledger. Check your connection and database migration, then refresh.</p> : loading || metadata.isPending ? <p>Loading decisions…</p> : <><div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">{[['Total',rows.length],['Draft',rows.filter(w=>metadata.data![w.id].status==='draft').length],['Under review',rows.filter(w=>metadata.data![w.id].status==='under_review').length],['Approved',rows.filter(w=>metadata.data![w.id].status==='approved').length],['Rejected',rows.filter(w=>metadata.data![w.id].status==='rejected').length],['Status not recorded',rows.filter(w=>metadata.data![w.id].status==='not_recorded').length]].map(([label,count])=><div key={label} className="rounded-xl border p-4" style={fieldStyle}><p className="text-sm">{label}</p><p className="text-2xl font-bold">{count}</p></div>)}</div>
  <p className="text-sm mb-3" role="status" style={{color:'var(--app-text-secondary)'}}>Showing {visible.length} of {rows.length} accessible decisions. Outcome history includes recorded activity across versions, not current target achievement. Assessment labels come from human-recorded post-implementation reviews.</p>{visible.length===0?<p>No matching decisions.</p>:<div className="overflow-x-auto rounded-xl border" style={fieldStyle}><table className="w-full text-left text-sm"><thead><tr>{['Decision','Origin (reported)','Approval','Category','Rationale (reported)','Outcome history','Last assessment','Last activity','Related','Created'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{visible.map(w=>{const m=metadata.data![w.id];const related=relatedOf(w,m);return <tr key={w.id} className="border-t align-top" style={{borderColor:'var(--app-border)'}}><td className="p-3"><button className="font-semibold text-left underline" onClick={()=>onNavigate('decision-record',w.id)}>{w.name}</button><div className="text-xs break-all" style={{color:'var(--app-text-muted)'}}>{w.id}</div></td><td className="p-3">{m.origin?origins[m.origin]||m.origin:'Not recorded'}{m.model&&<div className="text-xs">{m.model}</div>}{m.origin&&m.origin!=='human'&&<div className="text-xs" style={{color:'var(--app-text-muted)'}}>Imported — provenance self-reported</div>}</td><td className="p-3">{statuses[m.status]||m.status}</td><td className="p-3">{m.category||'—'}</td><td className="p-3 max-w-xs">{m.rationale?m.rationale:'Not recorded in version content.'}</td><td className="p-3">{outcomeCoverage.isError?'Unavailable':!outcomeCoverage.isSuccess?'Loading…':outcomeCoverage.data[w.id]?.reviewed?'Review recorded':outcomeCoverage.data[w.id]?.measured?'Measurement recorded':outcomeCoverage.data[w.id]?.planned?'Plan recorded':'No visible plan'}</td><td className="p-3">{m.latestAssessment?reviewLabels[m.latestAssessment]||m.latestAssessment:'—'}</td><td className="p-3">{m.lastEventAt?new Date(m.lastEventAt).toLocaleDateString():'—'}</td><td className="p-3">{related.length?<details><summary className="cursor-pointer">{related.length} related</summary><ul className="mt-2 space-y-1">{related.map(r=><li key={r.id}><button className="underline text-left" onClick={()=>onNavigate('decision-record',r.id)}>{r.name}</button></li>)}</ul><p className="text-xs mt-1" style={{color:'var(--app-text-muted)'}}>Matched by recorded decision category.</p></details>:'—'}</td><td className="p-3">{new Date(w.created_at).toLocaleDateString()}</td></tr>;})}</tbody></table></div>}</>}
 </main>;
}
