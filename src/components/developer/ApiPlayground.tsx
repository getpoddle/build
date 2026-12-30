import { useMemo, useState } from 'react';
import { Send, Loader2, Copy, CheckCircle2, XCircle, Clock, RefreshCw } from 'lucide-react';
import { OPERATION_GROUPS, findOperation, PRODUCT_OPERATIONS } from '../../lib/enterpriseApiEndpoints';
import { API_BASE, OPENAPI_URL, buildUrl, defaultBodyFor, defaultQueryFor, samplesFor, sendRequest, statusHint, type ApiResult } from './apiClient';

type Props={authorizedCodes:readonly string[]};

const input='w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-200';
const label='block text-sm font-medium text-slate-700 mb-1';
const copyButton='inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100';

type ResponseViewerProps={result:ApiResult};
function ResponseViewer({result}:ResponseViewerProps){
 const [tab,setTab]=useState<'structured'|'json'>('structured');
 return <div className="space-y-3">
  <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
   {(['structured','json'] as const).map(t=>
    <button key={t} onClick={()=>setTab(t)} className={'rounded-md px-3 py-1 text-sm font-medium '+(tab===t?'bg-violet-100 text-violet-800':'text-slate-600 hover:bg-slate-100')}>
     {t==='structured'?'Structured':'Raw JSON'}
    </button>)}
  </div>
  {tab==='json'
   ?<pre className="max-h-96 overflow-auto rounded-lg bg-slate-900 p-4 text-xs leading-relaxed text-slate-100" data-testid="raw-json">{result.raw||'(empty response body)'}</pre>
   :<StructuredResponse result={result}/>}
 </div>;
}

function StructuredResponse({result}:ResponseViewerProps){
 if(!result.ok)return <StatusLine result={result}/>;
 const data=result.body as Record<string,unknown>|null;
 if(!data||typeof data!=='object')return <StatusLine result={result}/>;
 return <div className="space-y-3">
  <StatusLine result={result}/>
  <ResponseSections data={data}/>
 </div>;
}

function StatusLine({result}:ResponseViewerProps){
 const Icon=result.ok?CheckCircle2:result.status===202?Clock:XCircle;
 const tone=result.ok?'text-emerald-700 bg-emerald-50 border-emerald-200':result.status===202?'text-amber-700 bg-amber-50 border-amber-200':'text-red-700 bg-red-50 border-red-200';
 return <div className={'flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium '+tone}>
  <Icon className="h-4 w-4 shrink-0" aria-hidden="true"/>
  <span>HTTP {result.status} · {statusHint(result.status)}</span>
  {result.retryAfter&&<span className="text-slate-600">Retry after {result.retryAfter}s</span>}
  <span className="text-slate-500">{result.durationMs} ms</span>
 </div>;
}

function ResponseSections({data}:{data:Record<string,unknown>}){
 const fields=Object.entries(data).filter(([,v])=>v!==null&&v!==undefined&&typeof v!=='object');
 const objects=Object.entries(data).filter(([,v])=>v!==null&&typeof v==='object');
 if(!fields.length&&!objects.length)return <p className="text-sm text-slate-500">The response contained no content.</p>;
 return <div className="space-y-3">
  {fields.length>0&&<dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
   {fields.map(([k,v])=><div key={k} className="min-w-0"><dt className="text-xs font-medium text-slate-500">{k}</dt><dd className="truncate text-sm text-slate-900">{String(v)}</dd></div>)}
  </dl>}
  {objects.map(([k,v])=><details key={k} className="rounded-lg border border-slate-200"><summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700">{k}</summary><pre className="max-h-72 overflow-auto bg-slate-50 px-3 pb-2 text-xs text-slate-700">{JSON.stringify(v,null,2)}</pre></details>)}
 </div>;
}

const KEY_OK=/^pdl_live_[0-9a-f]{64}$/;

export default function ApiPlayground({authorizedCodes}:Props){
 const [operationId,setOperationId]=useState('register_decision');
 const op=useMemo(()=>findOperation(operationId),[operationId]);
 const [query,setQuery]=useState<Record<string,string>>(()=>defaultQueryFor(findOperation('register_decision')));
 const [body,setBody]=useState(()=>defaultBodyFor(findOperation('register_decision')));
 const [key,setKey]=useState('');
 const [confirm,setConfirm]=useState(false);
 const [sending,setSending]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [result,setResult]=useState<ApiResult|null>(null);
 const [polling,setPolling]=useState<string|null>(null);
 const [pollStatus,setPollStatus]=useState<string|null>(null);
 const [lastDecisionId,setLastDecisionId]=useState('');
 const [lastSessionId,setLastSessionId]=useState('');
 const [copied,setCopied]=useState<string|null>(null);

 const authorizedSet=useMemo(()=>new Set(authorizedCodes),[authorizedCodes]);
 const operationAuthorized=useMemo(()=>{
  if(operationId==='get_access_summary')return true;
  const mappings=Object.values(PRODUCT_OPERATIONS).filter(codes=>codes.includes(operationId));
  if(!mappings.length)return false;
  return mappings.some(codes=>codes.every(code=>authorizedSet.has(code)));
 },[operationId,authorizedSet]);

 const selectOperation=(id:string)=>{
  const next=findOperation(id);
  setOperationId(id);setQuery(defaultQueryFor(next));setBody(defaultBodyFor(next));setResult(null);setError(null);setPolling(null);setPollStatus(null);
 };
 const setQueryField=(name:string,value:string)=>setQuery(q=>({...q,[name]:value}));

 const copy=(text:string,tag:string)=>{void navigator.clipboard?.writeText(text);setCopied(tag);setTimeout(()=>setCopied(null),1500);};

 const send=async()=>{
  if(sending||!confirm)return;
  if(!KEY_OK.test(key.trim())){setError('Enter a valid API key (starts with pdl_live_).');return;}
  setError(null);setSending(true);setResult(null);
  try{
   const r=await sendRequest(op,{key,body:op.method==='POST'?body:'',query});
   setResult(r);
   if(r.ok&&op.method==='POST'&&op.path==='/v1/decisions'){const id=(r.body as Record<string,unknown>|null)?.decision_id;if(typeof id==='string')setLastDecisionId(id);}
   if(r.ok&&op.path==='/v1/war-room'){const sid=(r.body as Record<string,unknown>|null)?.session_id;if(typeof sid==='string'){setLastSessionId(sid);}}
  }catch{
   setError('Request failed or outcome unknown. Check usage and session status before retrying.');
  }finally{
   setKey('');setConfirm(false);setSending(false);
  }
 };

 const pollSession=async()=>{
  if(!lastSessionId)return;
  setPolling(lastSessionId);setPollStatus('Checking session…');
  try{
   const op0=findOperation('session');
   const url=buildUrl(op0,{product:'war_room',session_id:lastSessionId});
   const response=await fetch(url,{headers:{Authorization:'Bearer '+key.trim()},redirect:'error',cache:'no-store'});
   const raw=await response.text();
   let parsed:unknown=null;try{parsed=JSON.parse(raw);}catch{/* keep null */}
   setResult({ok:response.ok,status:response.status,body:parsed,raw,durationMs:0,retryAfter:response.headers.get('retry-after')||undefined});
   setPollStatus(response.status===200?'Session complete.':response.status===202?'Still processing.':'Session not found or not accessible.');
  }catch{
   setPollStatus('Session check failed. The outcome is unknown; try again.');
  }finally{
   setKey('');setPolling(null);
  }
 };

 const samples=useMemo(()=>samplesFor(op,buildUrl(op,{...query,...(op.path==='/v1/decisions'&&!query.decision_id&&!query.request_id?{}:{}),...(op.path==='/v1/session'?{product:'war_room',session_id:query.session_id||'YOUR_SESSION_UUID'}:{})}),body),[op,query,body]);

 return <div className="space-y-6">
  <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
   <aside className="space-y-4">
    <div>
     <label className={label} htmlFor="playground-operation">Capability</label>
     <select id="playground-operation" className={input} value={operationId} onChange={e=>selectOperation(e.target.value)}>
      {OPERATION_GROUPS.map(g=><optgroup key={g.group} label={g.group}>{g.ids.map(id=>{const o=findOperation(id);return <option key={id} value={id}>{o.method} {o.path}</option>;})}</optgroup>)}
     </select>
    </div>
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
     <p className="font-medium text-slate-900">{op.summary}</p>
     <p className="mt-1 text-slate-600">{op.description}</p>
     {!operationAuthorized&&<p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">This capability is not in your current entitlements. Requests will be rejected.</p>}
    </div>
    <div className="rounded-lg border border-slate-200 p-3 text-xs text-slate-600">
     <p className="font-medium text-slate-800">Your last identifiers</p>
     <p className="mt-1 break-all">Decision: {lastDecisionId||'—'}</p>
     <p className="break-all">Session: {lastSessionId||'—'}</p>
    </div>
   </aside>
   <div className="space-y-5">
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
     <h3 className="font-semibold text-slate-900">{op.method} {op.path}</h3>
     {op.method==='GET'&&Object.keys(query).length>0&&<div className="grid gap-3 sm:grid-cols-2">
      {Object.entries(query).map(([name,value])=>{const p=op.params?.find(x=>x.name===name);return <div key={name}>
       <label className={label} htmlFor={'q-'+name}>{name}{p?.required?' *':''}</label>
       <input id={'q-'+name} className={input} value={value} onChange={e=>setQueryField(name,e.target.value)} placeholder={p?.description}/>
      </div>;})}
     </div>}
     {op.method==='POST'&&<div>
      <div className="flex items-center justify-between"><label className={label} htmlFor="playground-body">Request body (JSON)</label><button type="button" className={copyButton} onClick={()=>copy(body,'body')}>{copied==='body'?<CheckCircle2 className="h-3.5 w-3.5"/>:<Copy className="h-3.5 w-3.5"/>}Copy</button></div>
      <textarea id="playground-body" className={input+' font-mono text-xs'} rows={8} value={body} onChange={e=>setBody(e.target.value)} spellCheck={false}/>
     </div>}
     <div className="grid gap-3 sm:grid-cols-2">
      <div>
       <label className={label} htmlFor="playground-key">API key (used once, never stored)</label>
       <input id="playground-key" type="password" autoComplete="off" className={input} value={key} onChange={e=>setKey(e.target.value)} placeholder="pdl_live_…"/>
      </div>
      <div className="flex items-end">
       <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>
        <span>I authorize this request with my own credential and understand it counts toward usage.</span>
       </label>
      </div>
     </div>
     {error&&<p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
     <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={()=>void send()} disabled={sending||!confirm} className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
       {sending?<Loader2 className="h-4 w-4 animate-spin" aria-hidden="true"/>:<Send className="h-4 w-4" aria-hidden="true"/>}
       {sending?'Sending…':'Send request'}
      </button>
      {lastSessionId&&<button type="button" onClick={()=>void pollSession()} disabled={!!polling||!key.trim()} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-50">
       {polling?<Loader2 className="h-4 w-4 animate-spin" aria-hidden="true"/>:<RefreshCw className="h-4 w-4" aria-hidden="true"/>}
       Check session result
      </button>}
     </div>
     {pollStatus&&<p role="status" className="text-sm text-slate-600">{pollStatus}</p>}
     {result&&<ResponseViewer result={result}/>}
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
     <div className="flex items-center justify-between"><h3 className="font-semibold text-slate-900">Code samples</h3><a className="text-sm text-violet-700 underline" href={OPENAPI_URL} target="_blank" rel="noreferrer">OpenAPI spec</a></div>
     <div className="space-y-4">
      {samples.map(s=><div key={s.language}>
       <div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-700">{s.label}</span><button type="button" className={copyButton} onClick={()=>copy(s.code,s.language)}>{copied===s.language?<CheckCircle2 className="h-3.5 w-3.5"/>:<Copy className="h-3.5 w-3.5"/>}Copy</button></div>
       <pre className="mt-1 overflow-auto rounded-lg bg-slate-900 p-4 text-xs leading-relaxed text-slate-100" data-language={s.language}>{s.code}</pre>
      </div>)}
     </div>
     <p className="text-xs text-slate-500">Base URL {API_BASE}. Keys are never stored or logged by this page.</p>
    </div>
   </div>
  </div>
 </div>;
}
