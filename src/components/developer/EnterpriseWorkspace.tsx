import { useState } from 'react';
import { LayoutDashboard, LayoutGrid, PlayCircle, BookOpen, Route, GraduationCap } from 'lucide-react';
import { OPENAPI_URL, PORTAL_URL } from './apiClient';
import CapabilityCatalogue from './CapabilityCatalogue';
import ApiDocs from './ApiDocs';
import OnboardingGuide from './OnboardingGuide';
import ApiPlayground from './ApiPlayground';
import type { DeveloperAccount, DeveloperKey } from './types';

type Tab='overview'|'capabilities'|'playground'|'lifecycle'|'docs'|'onboarding';

const TABS:{id:Tab;label:string;Icon:typeof LayoutDashboard}[]=[
 {id:'overview',label:'Overview',Icon:LayoutDashboard},
 {id:'capabilities',label:'Capabilities',Icon:LayoutGrid},
 {id:'playground',label:'Playground',Icon:PlayCircle},
 {id:'lifecycle',label:'Decision lifecycle',Icon:Route},
 {id:'docs',label:'Docs & reference',Icon:BookOpen},
 {id:'onboarding',label:'Onboarding',Icon:GraduationCap},
];

const tabBase='flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition';
const card='rounded-xl border bg-white p-5 sm:p-6 space-y-4';

export default function EnterpriseWorkspace({accounts,keys,embedded,onRefresh}:{accounts:DeveloperAccount[];keys:DeveloperKey[];embedded:boolean;onRefresh:()=>void}){
 const [tab,setTab]=useState<Tab>('overview');
 const primary=accounts[0];
 const products=primary?.products??[];
 const availableCodes=products.filter(p=>p.available).map(p=>p.code);
 const credentials=primary?keys.filter(k=>k.account_id===primary.account_id):[];
 const activeKeys=credentials.filter(k=>k.available&&!k.revoked_at&&Date.parse(k.expires_at)>Date.now());
 const ready=products.some(p=>p.available);
 const hasKey=activeKeys.length>0;
 const authorized=ready&&hasKey;

 return <div className="space-y-6">
  {!embedded&&<header><h1 className="text-2xl font-bold text-slate-900">Enterprise API</h1></header>}
  <nav aria-label="Enterprise API sections" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5">
   {TABS.map(({id,label,Icon})=><button key={id} type="button" onClick={()=>setTab(id)} aria-current={tab===id?'page':undefined} className={tabBase+(tab===id?' bg-violet-700 text-white':' text-slate-700 hover:bg-slate-100')}>
    <Icon className="h-4 w-4" aria-hidden="true"/>{label}
   </button>)}
  </nav>

  {tab==='overview'&&<OverviewTab accounts={accounts} keys={keys} authorized={authorized} ready={ready} hasKey={hasKey} onRefresh={onRefresh} onNavigate={setTab}/>}
  {tab==='capabilities'&&<div className={card}><h2 className="text-lg font-semibold text-slate-900">Capability catalogue</h2><p className="text-sm text-slate-600">Every capability across the four suites, with licence availability and documented endpoints. Statuses reflect your current entitlements and the published specification — nothing is marked available unless it is both licensed and implemented.</p><CapabilityCatalogue availableCodes={availableCodes}/></div>}
  {tab==='playground'&&<div className="space-y-4">
   {!ready&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">No capabilities are enabled on your licence yet. Enable one with your account representative, then return here.</p>}
   {ready&&!hasKey&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">You have enabled capabilities but no active key. Generate one in the <a className="underline" href={PORTAL_URL} target="_blank" rel="noreferrer">developer console</a> or ask your administrator.</p>}
   <ApiPlayground authorizedCodes={availableCodes}/>
  </div>}
  {tab==='lifecycle'&&<LifecycleTab/>}
  {tab==='docs'&&<ApiDocs/>}
  {tab==='onboarding'&&<OnboardingGuide hasAccount={accounts.length>0} hasKey={hasKey} ready={ready}/>}
 </div>;
}

function OverviewTab({accounts,keys,authorized,ready,onRefresh,onNavigate}:{accounts:DeveloperAccount[];keys:DeveloperKey[];authorized:boolean;ready:boolean;hasKey:boolean;onRefresh:()=>void;onNavigate:(t:Tab)=>void}){
 return <div className="space-y-4">
  {accounts.map(a=>{
   const readyProducts=a.products.filter(p=>p.available);
   const credentials=keys.filter(k=>k.account_id===a.account_id);
   const active=credentials.filter(k=>k.available&&!k.revoked_at&&Date.parse(k.expires_at)>Date.now());
   return <article key={a.account_id} className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h2 className="text-lg font-semibold text-slate-900">{a.company}</h2>
     <span className={'rounded-full px-3 py-1 text-sm font-medium '+(readyProducts.length&&active.length?'bg-emerald-50 text-emerald-800':'bg-amber-50 text-amber-800')}>
      {readyProducts.length&&active.length?'API access configured':readyProducts.length?'API key needed':'Access not active'}
     </span>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
     <Stat label="Licensed capabilities" value={String(readyProducts.length)+(a.products.length!==readyProducts.length?' of '+a.products.length:'')} hint={readyProducts.length===a.products.length?'All licensed capabilities are enabled':'Some licensed capabilities are not enabled yet'}/>
     <Stat label="Active credentials" value={String(active.length)} hint={active.length?'Eligible keys on this account':'No eligible key. Issue one in the developer console'}/>
     <Stat label="Integration readiness" value={authorized?'Ready':'In progress'} hint={authorized?'Capabilities enabled and a key is active':ready?'Awaiting an active credential':'Awaiting enabled capabilities'}/>
    </div>
    <div className="space-y-2">
     <h3 className="font-semibold text-slate-900">Usage this month</h3>
     {readyProducts.length===0?<p className="text-sm text-slate-600">No active capabilities yet.</p>:readyProducts.map(p=>{
      const pct=Math.min(100,Math.round(p.consumed*100/Math.max(1,p.monthly_limit)));
      return <div key={p.code} className="space-y-1">
       <div className="flex justify-between text-sm"><span className="font-medium text-slate-800">{p.name}</span><span className="text-slate-600">{p.consumed.toLocaleString()} / {p.monthly_limit.toLocaleString()} · {p.requests_per_minute}/min</span></div>
       <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={'h-full rounded-full '+(pct>=90?'bg-red-500':pct>=70?'bg-amber-500':'bg-violet-600')} style={{width:pct+'%'}}/></div>
      </div>;})}
    </div>
    <div className="space-y-2 border-t border-slate-100 pt-3">
     <h3 className="font-semibold text-slate-900">Credentials</h3>
     {credentials.length===0?<p className="text-sm text-slate-600">No credentials recorded for this account.</p>:credentials.map(k=>{
      const expired=Date.parse(k.expires_at)<=Date.now();
      const state=k.revoked_at?'Revoked':expired?'Expired':k.available?'Active':'Unavailable';
      return <p key={k.id} className="text-sm break-all text-slate-700">Key ending {k.id.slice(-8)} · {state} · Expires {new Date(k.expires_at).toLocaleDateString()} · Scopes: {k.products.length?k.products.join(', '):'none'}</p>;})}
     <p className="text-sm text-slate-600">Keys are issued by your administrator or generated in the developer console, shown once, and never displayed again.</p>
    </div>
    <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-3">
     <button type="button" onClick={()=>onNavigate('playground')} className="inline-flex items-center rounded-lg px-4 py-2.5 font-semibold text-sm bg-violet-700 text-white">Try a decision</button>
     <button type="button" onClick={()=>onNavigate('capabilities')} className="rounded-lg border px-4 py-2.5 text-sm">View capabilities</button>
     <a className="rounded-lg border px-4 py-2.5 text-sm" href={OPENAPI_URL} target="_blank" rel="noreferrer">API reference</a>
     <button type="button" onClick={onRefresh} className="rounded-lg border px-4 py-2.5 text-sm">Refresh usage</button>
    </div>
   </article>;})}
 </div>;
}

function Stat({label,value,hint}:{label:string;value:string;hint:string}){
 return <div className="rounded-lg border border-slate-200 p-3">
  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
  <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
  <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
 </div>;
}

const STAGES:{name:string;detail:string;api:string;status:'live'|'partial'}[]=[
 {name:'1. Intake',detail:'Register the decision with title, description and category. Your Idempotency-Key becomes the request identifier.',api:'POST /v1/decisions (workflow=register)',status:'live'},
 {name:'2. Analysis',detail:'Atomically create the record and enqueue War Room deliberation.',api:'POST /v1/decisions (workflow=analysis) → poll GET /v1/session',status:'live'},
 {name:'3. Evidence verification',detail:'Identify claims, load them, and record independent reviewer verdicts with a dedicated reviewer credential.',api:'GET/POST /v1/evidence-identification, /v1/evidence-verification',status:'live'},
 {name:'4. Deliberation',detail:'War Room sessions process asynchronously and attach advisory analysis; they never approve or commit the decision.',api:'POST /v1/war-room + GET /v1/session',status:'live'},
 {name:'5. Authorization',detail:'Record agent action requests for governance review. Responses always block execution (denied or review required).',api:'POST /v1/authorizations',status:'live'},
 {name:'6. Decision recording',detail:'Read the validated unified record, or bundle up to six sections in one call.',api:'GET /v1/decisions?view=unified or include=…',status:'live'},
 {name:'7. Outcome evaluation',detail:'Record customer-reported outcomes after execution; retrieve them for comparison.',api:'POST/GET /v1/outcome-intelligence',status:'live'},
 {name:'8. Institutional memory',detail:'Search the canonical ledger and full audit trail, preserving identifiers, provenance and organizational ownership.',api:'GET /v1/decision-ledger, /v1/decision-trail',status:'live'},
];

function LifecycleTab(){
 return <div className={card}>
  <div><h2 className="text-lg font-semibold text-slate-900">Integrated decision lifecycle</h2>
  <p className="mt-1 text-sm text-slate-600">All eight stages run through the same /v1 gateway with one credential model. Identifiers, evidence provenance, session references and organizational ownership are preserved across stages: the decision_id returned at intake links every later call, and the Idempotency-Key of an analysis submission recovers its result without re-running AI.</p></div>
  <ol className="space-y-3">
   {STAGES.map(s=><li key={s.name} className="flex gap-3 rounded-lg border border-slate-200 p-3">
    <div className="min-w-0 flex-1">
     <p className="text-sm font-semibold text-slate-900">{s.name}</p>
     <p className="mt-0.5 text-sm text-slate-600">{s.detail}</p>
     <p className="mt-1"><code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">{s.api}</code></p>
    </div>
    <span className={'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium '+(s.status==='live'?'bg-emerald-50 text-emerald-800':'bg-amber-50 text-amber-800')}>{s.status==='live'?'Available':'Partial'}</span>
   </li>)}
  </ol>
 </div>;
}
