import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { API_SUITES, PUBLIC_API_CODES, suiteSelection } from '../../lib/enterpriseApiCatalogue';
import EnterpriseApiCredits from './EnterpriseApiCredits';
import EnterpriseApiExecution from './EnterpriseApiExecution';
import EnterpriseApiEconomics from './EnterpriseApiEconomics';
import EnterpriseApiDevelopers from './EnterpriseApiDevelopers';
import EnterpriseApiCosts from './EnterpriseApiCosts';
import EnterpriseApiCommercial from './EnterpriseApiCommercial';

type Product = {code:string; enabled:boolean; family:string; display_name:string; runtime_ready:boolean};
type AgentGrant = {agent_id:string;key_id:string;agent_name:string;action_code:string;category:string;max_amount_minor:number;currency:string;authority_reference:string};
type ReviewerGrant={reviewer_id:string;key_id:string;reviewer_name:string;authority_reference:string};
const emptyReviewer={name:'',authority_reference:''};
const emptyAgent={agent_name:'',action_code:'',category:'operational',max_amount_minor:'0',currency:'EUR',authority_reference:''};
const requiredAgentScopes=['decision_ledger','decision_assurance','delegation_of_authority'];
type Credential = {id:string; account_id:string; expires_at:string; revoked_at:string|null};
type Entitlement = {account_id:string; contract_id:string; product_code:string; enabled:boolean; monthly_limit:number; requests_per_minute:number; valid_from:string; valid_until:string};
type Snapshot = {products:Product[]; keys:Credential[]; entitlements:Entitlement[]; scopes:{key_id:string; product_code:string}[]; usage:{account_id:string; product_code:string; period_start:string; consumed:number}[]};
type Account = {id:string; legal_company_name:string; status:string; organization_id:string|null};
type Licence = {account_id:string;contract_id:string;organization_id:string|null;status:string;access_start:string;access_end:string};
type Contract = {id:string; account_id:string; status:string; start_date:string|null; end_date:string|null};
const field='mt-1 rounded-lg border border-slate-300 bg-white p-2.5 w-full min-w-0 focus:outline-none focus:ring-2 focus:ring-violet-500';
const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50';
const descriptions:Record<string,string>={"war_room":"Multi-agent decision analysis and synthesis.","quick_analysis":"Rapid advisory analysis.","decision_ledger":"Retrieve recorded decisions.","decision_map":"Explore relationships between decisions.","decision_trail":"Inspect decision history and supporting records.","decision_replay":"Review how a decision developed.","decision_ownership":"Identify accountable decision owners.","decision_assurance":"Review assurance status.","decision_exposure":"Review recorded decision risks.","delegation_of_authority":"Review delegated authority.","evidence_identification":"Retrieve identified evidence.","evidence_verification":"Review evidence verification records.","outcome_intelligence":"Review recorded outcomes.","pattern_intelligence":"Explore decision patterns.","governance_reporting":"Retrieve governance reporting data."};
const localDate=(s:string)=>{const d=new Date(s);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
export default function EnterpriseApi() {
 const [view,setView]=useState('setup');
 const [search,setSearch]=useState('');
 const [availability,setAvailability]=useState('all');
 const [monitorView,setMonitorView]=useState('usage');
 const [data,setData]=useState<Snapshot|null>(null);
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [contracts,setContracts]=useState<Contract[]>([]);
 const [licences,setLicences]=useState<Licence[]>([]);
 const [account,setAccount]=useState('');
 const [scopes,setScopes]=useState<string[]>([]);
 const [expiry,setExpiry]=useState('');
 const [accessMode,setAccessMode]=useState<'production'|'test'>('production');
 const [rotate,setRotate]=useState<string|null>(null);
 const [secret,setSecret]=useState('');
 const [agentMode,setAgentMode]=useState(false);
 const [reviewerMode,setReviewerMode]=useState(false);
 const [reviewer,setReviewer]=useState(emptyReviewer);
 const [reviewerGrants,setReviewerGrants]=useState<ReviewerGrant[]>([]);
 const [reviewerListAvailable,setReviewerListAvailable]=useState(false);
 const [issuedReviewer,setIssuedReviewer]=useState('');
 const [agent,setAgent]=useState(emptyAgent);
 const [agentGrants,setAgentGrants]=useState<AgentGrant[]>([]);
 const [agentListAvailable,setAgentListAvailable]=useState(false);
 const [agentListAccount,setAgentListAccount]=useState('');
 const [agentListError,setAgentListError]=useState(false);
 const [issuedAgent,setIssuedAgent]=useState('');
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 async function load() {
  const [s,a,c,l]=await Promise.all([supabase.rpc('enterprise_api_admin_snapshot'),supabase.from('enterprise_accounts').select('id,legal_company_name,status,organization_id').order('legal_company_name'),supabase.from('enterprise_contracts').select('id,account_id,status,start_date,end_date'),supabase.from('enterprise_licences').select('account_id,contract_id,organization_id,status,access_start,access_end')]);
  if(s.error||a.error||c.error||l.error){throw new Error('Unable to load API administration.');}
  const snapshot=s.data as Snapshot;setData({...snapshot,products:snapshot.products.filter(p=>p.code!=="war_room_synthesis")});setAccounts(a.data as Account[]);setContracts(c.data as Contract[]);setLicences(l.data as Licence[]);
 }
 useEffect(()=>{void load().catch(()=>setError('Unable to load API administration.'));},[]);
 async function run(action:()=>Promise<void>) {
  setBusy(true);setError('');setNotice('');
  try {await action();setNotice('Action completed.');try{await load();}catch{setError('Action completed, but refresh failed.');}}
  catch {setError('Action failed. Verify the current account, contract and permissions.');}
  finally {setBusy(false);}
 }
 async function rpc(name:string,args:Record<string,unknown>) {const {error}=await supabase.rpc(name,args);if(error)throw error;}
 function selectAccount(id:string){setAccount(id);setScopes([]);setRotate(null);setExpiry('');setSecret('');setAgentMode(false);setAgent(emptyAgent);setIssuedAgent('');setAgentListAvailable(false);setAgentListAccount('');setAgentGrants([]);setReviewerMode(false);setReviewer(emptyReviewer);setIssuedReviewer('');}
 useEffect(()=>{let active=true;setAgentListAvailable(false);setAgentListAccount('');setAgentListError(false);setAgentGrants([]);if(account&&(view==='keys'||view==='agents')&&!busy){void supabase.rpc('enterprise_api_admin_agent_grants',{p_account:account}).then(({data,error})=>{if(!active)return;if(!error&&Array.isArray(data)){setAgentGrants(data as AgentGrant[]);setAgentListAccount(account);setAgentListAvailable(true);}else setAgentListError(true);},()=>{if(active)setAgentListError(true);});}return()=>{active=false;};},[account,view,secret,busy]);
 useEffect(()=>{let active=true;setReviewerListAvailable(false);setReviewerGrants([]);if(account&&view==='keys'){void supabase.rpc('enterprise_api_admin_evidence_reviewers',{p_account:account}).then(({data,error})=>{if(active&&!error&&Array.isArray(data)){setReviewerGrants(data as ReviewerGrant[]);setReviewerListAvailable(true);}});}return()=>{active=false;};},[account,view,secret,busy]);
 const today=new Date().toISOString().slice(0,10);
 const currentLicences=licences.filter(l=>l.account_id===account&&l.organization_id&&l.organization_id===accounts.find(a=>a.id===account)?.organization_id&&l.status==='active'&&l.access_start<=today&&l.access_end>=today);
 const eligible=(data?.entitlements||[]).filter(e=>accounts.some(a=>a.id===account&&a.status==='active')&&contracts.some(c=>c.id===e.contract_id&&c.account_id===account&&c.status==='active'&&!!c.start_date&&!!c.end_date&&c.start_date<=today&&c.end_date>=today)&&currentLicences.some(l=>l.contract_id===e.contract_id)&&e.account_id===account&&e.enabled&&PUBLIC_API_CODES.has(e.product_code)&&new Date(e.valid_from)<=new Date()&&new Date(e.valid_until)>new Date()&&data?.products.some(p=>p.code===e.product_code&&p.enabled&&p.runtime_ready));
 const eligibleCodes=eligible.map(e=>e.product_code).sort().join(',');
 const expiryFor=(e:Entitlement)=>Math.min(Date.parse(e.valid_until),Date.parse((contracts.find(c=>c.id===e.contract_id)?.end_date||'')+'T00:00:00Z')+86400000,Math.max(...currentLicences.filter(l=>l.contract_id===e.contract_id).map(l=>Date.parse(l.access_end+'T00:00:00Z')+86400000)));
 const expiryBound = Math.min(Date.now()+(accessMode==='test'?1:364)*86400000,...eligible.filter(e=>scopes.includes(e.product_code)).map(expiryFor));
 const expiryDate=Date.parse(expiry);
 const expiryValid=Number.isFinite(expiryDate)&&expiryDate>Date.now()&&expiryDate<=expiryBound;
 useEffect(()=>{if(view==='keys'&&!rotate&&!secret){setScopes(reviewerMode?(eligibleCodes.split(',').includes('evidence_verification')?['evidence_verification']:[]):agentMode?eligibleCodes.split(',').filter(c=>requiredAgentScopes.includes(c)):eligibleCodes?eligibleCodes.split(','):[]);}},[account,view,eligibleCodes,rotate,secret,reviewerMode,agentMode]);
 const contractExpiryKey = eligible.filter(e=>scopes.includes(e.product_code)).map(e=>new Date(expiryFor(e)).toISOString()).sort().join(',');
 useEffect(()=>{
   if(view!=='keys'||secret||!scopes.length)return;
   const until=Math.min(Date.now()+(accessMode==='test'?1:364)*86400000,...contractExpiryKey.split(',').filter(Boolean).map(s=>Date.parse(s)));
   setExpiry(localDate(new Date(until).toISOString()));
 },[account,view,accessMode,contractExpiryKey,rotate,secret,scopes.length]);
 const selectedAccount=accounts.find(a=>a.id===account);
 const agentValid=!agentMode||(agentListAvailable&&requiredAgentScopes.every(s=>scopes.includes(s))&&agent.agent_name.trim().length>0&&agent.agent_name.trim().length<=100&&/^[a-z][a-z0-9_.-]{2,79}$/.test(agent.action_code)&&/^[A-Z]{3}$/.test(agent.currency)&&/^\d+$/.test(agent.max_amount_minor)&&Number.isSafeInteger(Number(agent.max_amount_minor))&&Number(agent.max_amount_minor)<=1e12&&agent.authority_reference.trim().length>0&&agent.authority_reference.trim().length<=500);
 const reviewerValid=!reviewerMode||(reviewerListAvailable&&!rotate&&scopes.length===1&&scopes[0]==='evidence_verification'&&reviewer.name.trim().length>0&&reviewer.name.trim().length<=100&&reviewer.authority_reference.trim().length>0&&reviewer.authority_reference.trim().length<=500);
 const section=['setup','keys','developers','agents'].includes(view)?'customer':['products','commercial'].includes(view)?'catalogue':'operations';
 const name=(id:string)=>accounts.find(a=>a.id===id)?.legal_company_name||id;
 return <section className="space-y-5 rounded-xl bg-white p-3 sm:p-6 text-slate-900 min-w-0">
 <h2 className="text-xl font-bold">Enterprise API</h2>
 <p className="text-sm text-slate-600">Configure live production access for contracted customers, or use a short-lived internal test credential.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <button disabled={busy} onClick={()=>void run(async()=>{})} className={button}>Refresh</button>
 {!data&&!error&&<p>Loading…</p>}
 {data&&<>
 <nav aria-label="API management sections" className="flex flex-wrap gap-2 border-b pb-4">
 {([['customer','Customer access','setup'],['catalogue','API catalogue','products'],['operations','Operations','monitor']] as const).map(([id,label,target])=><button key={id} type="button" disabled={busy||!!secret} aria-current={section===id?'page':undefined} onClick={()=>setView(target)} className={'rounded-lg px-4 py-2 text-sm font-medium '+(section===id?'bg-violet-100 text-violet-900':'text-slate-600 hover:bg-slate-100')}>{label}</button>)}
 </nav>
 <nav aria-label="Section actions" className="flex flex-wrap gap-2">{(section==='customer'?[['setup','Capabilities & limits'],['keys','Credentials'],['agents','Agent Workforce'],['developers','Developer access']]:section==='catalogue'?[['products','Availability'],['commercial','Pricing']]:[['monitor','Usage & health'],['test','Diagnostics']]).map(([id,label])=><button key={id} disabled={busy||!!secret} aria-current={view===id?'page':undefined} className={button+(view===id?' ring-2 ring-violet-500':'')} onClick={()=>setView(id)}>{label}</button>)}</nav>
 {view==='overview'&&<div className="space-y-4">
 <div className="grid gap-3 sm:grid-cols-3">{[['Enterprise customers',accounts.length],['Available capabilities',data.products.filter(p=>p.enabled).length],['Unexpired keys',data.keys.filter(k=>!k.revoked_at&&new Date(k.expires_at)>new Date()).length]].map(([label,count])=><div key={label} className="rounded-xl border p-4"><p className="text-sm text-slate-600">{label}</p><p className="mt-2 text-3xl font-semibold">{count}</p></div>)}</div>
 <h3 className="text-lg font-semibold">Set up API access</h3>
 <div className="grid gap-3 md:grid-cols-3">{[['products','1. Check product availability','Confirm the capability is ready and approved for platform-wide availability.'],['setup','2. Configure customer access','Select a customer, contract, capability and usage limits.'],['keys','3. Issue an API key','Choose permitted capabilities and an expiry date.']].map(([id,title,description])=><button key={id} onClick={()=>setView(id)} className="rounded-xl border p-4 text-left hover:border-violet-500"><strong>{title}</strong><p className="mt-2 text-sm text-slate-600">{description}</p></button>)}</div>
 </div>}
 {view==='products'&&<div className="space-y-3"><p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">These switches affect all customers with matching access permissions. Enable only approved, runtime-ready capabilities.</p>
 <h3 className="font-semibold">API capabilities</h3><div className="grid gap-3 sm:grid-cols-2"><label>Search capabilities<input className={field} value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Availability<select className={field} value={availability} onChange={e=>setAvailability(e.target.value)}><option value="all">All</option><option value="available">Available</option><option value="disabled">Disabled</option><option value="pending">Not ready</option></select></label></div>
 {data.products.filter(p=>PUBLIC_API_CODES.has(p.code)&&(p.display_name+" "+p.code+" "+p.family).toLowerCase().includes(search.toLowerCase())&&(availability==="all"||(availability==="available"&&p.enabled&&p.runtime_ready)||(availability==="disabled"&&!p.enabled&&p.runtime_ready)||(availability==="pending"&&!p.runtime_ready))).map(p=><div key={p.code} className="flex flex-wrap gap-3 items-center justify-between rounded-xl border p-4"><span className="min-w-0 flex-1"><strong>{p.display_name || p.code}</strong><span className="block text-sm text-slate-600">{descriptions[p.code]||'See developer documentation for capability details.'}</span>{p.family} — {!p.runtime_ready?'Not ready':p.enabled?'Enabled':'Disabled'}</span><button disabled={busy||!p.runtime_ready} className={button} onClick={()=>{if(window.confirm('Change global product availability for all customers with matching access records?'))void run(()=>rpc('enterprise_api_admin_set_product',{p_code:p.code,p_enabled:!p.enabled}));}}>{p.enabled?'Disable':'Enable'}</button></div>)}
 </div>}
 {(section==='customer')&&<div className="rounded-xl border p-4 space-y-2"><h3 className="font-semibold">Select enterprise customer</h3><p className="text-sm text-slate-600">All changes below apply to this customer only.</p><label className="block">Customer<select className={field} disabled={busy||!!secret} value={account} onChange={e=>selectAccount(e.target.value)}><option value="">Select customer</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.legal_company_name} ({a.status})</option>)}</select></label>
 {!account&&<p className="text-sm text-slate-600">Choose a customer to get started. Create the account and contract in enterprise administration if missing.</p>}{account&&accounts.find(a=>a.id===account)?.status!=='active'&&<p role="status" className="text-amber-800">This account is not active. Activate it before testing access.</p>}</div>}
 {(section==='customer')&&account&&<div className="grid gap-3 sm:grid-cols-3">{[['Configured capabilities',data.entitlements.filter(e=>e.account_id===account).length],['Currently eligible capabilities',eligible.length],['Unexpired keys',data.keys.filter(k=>k.account_id===account&&!k.revoked_at&&new Date(k.expires_at)>new Date()).length]].map(([label,count])=><div key={label} className="rounded-xl border p-4"><p className="text-sm text-slate-600">{label}</p><strong className="text-2xl">{count}</strong></div>)}</div>}
 {view==='setup'&&account&&<SuiteSetup key={account} account={account} accounts={accounts} contracts={contracts} data={data} busy={busy} run={run} rpc={rpc} onKeys={()=>{setScopes([]);setView('keys');}}/>}
 {view==='agents'&&account&&<div className="space-y-4 rounded-xl border p-4">
 <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">Agent Workforce</h3><p className="text-sm text-slate-600">Manage customer agents and their delegated action limits. All requests remain review-only; Poddle does not execute external actions.</p></div><button className={button} disabled={busy||!agentListAvailable||agentListAccount!==account||!requiredAgentScopes.every(code=>eligible.some(e=>e.product_code===code))} onClick={()=>{setRotate(null);setAgent(emptyAgent);setReviewerMode(false);setAgentMode(true);setScopes(requiredAgentScopes);setView('keys');}}>Register agent</button></div>
 {agentListError?<p role="alert" className="text-amber-800">Agent registry unavailable. Refresh after verifying the deployment and permissions.</p>:!agentListAvailable||agentListAccount!==account?<p role="status">Loading agent registry…</p>:agentGrants.length===0?<p className="rounded-lg bg-slate-50 p-4 text-sm">No registered agents for this customer.</p>:<>
 <p className="text-sm text-slate-600">Showing {agentGrants.length} registered grants{agentGrants.length===500?' (latest 500)':''}. Credential status is not execution approval or a live health check.</p>
 {agentGrants.map(g=>{const key=data.keys.find(k=>k.id===g.key_id&&k.account_id===account);const expires=key?Date.parse(key.expires_at):NaN;const revoked=!!key?.revoked_at;const expired=Number.isFinite(expires)&&expires<=Date.now();const scopeReady=requiredAgentScopes.every(code=>eligible.some(e=>e.product_code===code)&&data.scopes.some(s=>s.key_id===g.key_id&&s.product_code===code));const status=!key||!Number.isFinite(expires)?'Credential status unavailable':revoked?'Revoked':expired?'Expired':!scopeReady?'Access restricted':'Credential valid · Review only';return <article aria-label={g.agent_name} key={g.agent_id} className="rounded-lg border p-3 space-y-2 min-w-0">
 <div className="flex flex-wrap items-center justify-between gap-2"><strong className="break-all">{g.agent_name}</strong><span className="text-sm font-medium">{status}</span></div>
 <dl className="grid gap-2 sm:grid-cols-2 text-sm"><div><dt className="text-slate-600">Action</dt><dd className="break-all">{g.action_code}</dd></div><div><dt className="text-slate-600">Decision category</dt><dd>{g.category}</dd></div><div><dt className="text-slate-600">Maximum amount (minor units)</dt><dd>{g.max_amount_minor.toLocaleString()} {g.currency}</dd></div><div><dt className="text-slate-600">Delegation reference</dt><dd className="break-all">{g.authority_reference}</dd></div><div><dt className="text-slate-600">Agent ID</dt><dd className="break-all">{g.agent_id}</dd></div><div><dt className="text-slate-600">Credential expires</dt><dd>{key?.expires_at||'Unavailable'}</dd></div></dl>
 <button className={button} disabled={busy||!key||revoked} onClick={()=>{if(key&&!key.revoked_at&&window.confirm('Revoke this agent credential permanently?'))void run(()=>rpc('enterprise_api_admin_revoke',{p_key:key.id}));}}>Revoke agent credential</button>
 </article>;})}</>}
 </div>}
 {view==='keys'&&account&&<div className="space-y-4 rounded-xl border p-4">
 <h3 className="font-semibold">Issue or rotate API key</h3><p className="text-sm text-slate-600">Production credentials are contract-bound and shown only once. Use only on your server.</p>
 {!eligible.length&&<div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{selectedAccount?.status!=='active'?'Activate this customer in Customers & contracts.':!contracts.some(c=>c.account_id===account&&c.status==='active'&&!!c.start_date&&!!c.end_date&&c.start_date<=today&&c.end_date>=today)?'This customer needs a current active contract.':!currentLicences.length?'No active enterprise licence matches this account’s organization and contract. Resolve the licence in Customers & contracts.':!data.products.some(p=>p.enabled&&p.runtime_ready)?'No API capabilities have been released yet.':'Enable customer access for an available capability.'} <button className={button} onClick={()=>setView('setup')}>Configure access</button> <button className={button} onClick={()=>setView('products')}>Product catalogue</button></div>}
 <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(secret||!scopes.length||!expiryValid||!agentValid||!reviewerValid||selectedAccount?.status!=='active'||scopes.some(code=>!eligible.some(e=>e.product_code===code)))return;if(rotate&&!window.confirm('Rotate and immediately revoke the old key?'))return;void run(async()=>{const {data,error}=await supabase.functions.invoke('enterprise-api-admin-credential',{body:{account_id:account,products:scopes,expires_at:new Date(expiry).toISOString(),rotate_key_id:rotate,...(agentMode?{agent:{...agent,max_amount_minor:Number(agent.max_amount_minor)}}:{}),...(reviewerMode?{reviewer}:{})}});if(error||typeof data?.credential!=='string')throw new Error('Issuance failed');setSecret(data.credential);setIssuedAgent(typeof data.agent_id==='string'?data.agent_id:'');setIssuedReviewer(typeof data.reviewer_id==='string'?data.reviewer_id:'');setRotate(null);setAgentMode(false);setAgent(emptyAgent);setReviewerMode(false);setReviewer(emptyReviewer);});}}>
 <fieldset disabled={busy||!account||!!secret} className="space-y-2"><p>{rotate?'Rotating '+rotate:'New credential'}</p>
 <label className="block font-medium">Credential type<select className={field} value={reviewerMode?'reviewer':agentMode?'agent':'standard'} onChange={e=>{const dedicated=e.target.value==='agent',review=e.target.value==='reviewer';setAgentMode(dedicated);setReviewerMode(review);if(dedicated)setScopes(eligible.filter(p=>requiredAgentScopes.includes(p.product_code)).map(p=>p.product_code));else if(review)setScopes(eligible.some(p=>p.product_code==='evidence_verification')?['evidence_verification']:[]);else setScopes(eligible.map(p=>p.product_code));}}><option value="standard">Standard enterprise API key</option><option value="agent" disabled={!agentListAvailable}>Dedicated AI agent (review only)</option><option value="reviewer" disabled={!reviewerListAvailable||!!rotate||!eligible.some(p=>p.product_code==='evidence_verification')}>Dedicated evidence reviewer</option></select></label>
 {agentMode&&<div className="rounded-lg border border-violet-200 p-3 space-y-3"><p className="text-sm text-slate-600">Register one action category and amount ceiling from a documented customer delegation. Matching requests still require independent approval; this key cannot authorize execution.</p>
 <label>Agent name<input className={field} required maxLength={100} value={agent.agent_name} onChange={e=>setAgent({...agent,agent_name:e.target.value})}/></label>
 <label>Exact action code<input className={field} required maxLength={80} placeholder="erp.purchase_order.create" value={agent.action_code} onChange={e=>setAgent({...agent,action_code:e.target.value})}/></label>
 <label>Decision category<select className={field} value={agent.category} onChange={e=>setAgent({...agent,category:e.target.value})}>{['strategic','operational','people','financial','product','other'].map(c=><option key={c}>{c}</option>)}</select></label>
 <div className="grid gap-2 sm:grid-cols-2"><label>Maximum amount (minor currency units)<input className={field} required type="number" min="0" max="1000000000000" step="1" value={agent.max_amount_minor} onChange={e=>setAgent({...agent,max_amount_minor:e.target.value})}/></label><label>Currency code<input className={field} required maxLength={3} value={agent.currency} onChange={e=>setAgent({...agent,currency:e.target.value.toUpperCase()})}/></label></div>
 <label>Customer delegation reference<input className={field} required maxLength={500} placeholder="Approved delegation document reference, not a secret" value={agent.authority_reference} onChange={e=>setAgent({...agent,authority_reference:e.target.value})}/></label>
 <p className="text-sm text-slate-600">Requires Decision Ledger, Decision Assurance and Delegation of Authority scopes. Amount and currency are customer assertions; no currency conversion or independent verification.</p></div>}
 {reviewerMode&&<div className="rounded-lg border border-violet-200 p-3 space-y-3"><p className="text-sm text-slate-600">Issue a distinct credential to the designated evidence reviewer. Only the Evidence Verification capability is allowed. Separate credentials do not by themselves establish organizational independence.</p><label>Reviewer name<input className={field} required maxLength={100} value={reviewer.name} onChange={e=>setReviewer({...reviewer,name:e.target.value})}/></label><label>Reviewer authority reference<input className={field} required maxLength={500} value={reviewer.authority_reference} onChange={e=>setReviewer({...reviewer,authority_reference:e.target.value})}/></label></div>}
 <label className="block font-medium">Credential duration<select className={field} value={accessMode} onChange={e=>setAccessMode(e.target.value as 'production'|'test')}><option value="production">Production — until entitlement expiry (max. 1 year)</option><option value="test">Internal test — up to 24 hours</option></select></label>
 <p className="text-sm text-slate-600">{accessMode==='production'?'Live access uses the customer’s active contract, scopes and quotas.':'Short-lived live credential for isolated internal testing; this is not a separate sandbox.'}</p>
 <div className="flex gap-2"><button type="button" disabled={reviewerMode} className={button} onClick={()=>setScopes(eligible.map(e=>e.product_code))}>Select all eligible capabilities</button><button type="button" disabled={reviewerMode} className={button} onClick={()=>setScopes([])}>Clear selection</button></div>
 {eligible.map(e=><label key={e.product_code} className="block"><input type="checkbox" disabled={reviewerMode} checked={scopes.includes(e.product_code)} onChange={v=>setScopes(old=>v.target.checked?[...old,e.product_code]:old.filter(x=>x!==e.product_code))}/> {data.products.find(p=>p.code===e.product_code)?.display_name||e.product_code}</label>)}
 <label className="block">Expires (local time)<input required type="datetime-local" className={field} value={expiry} max={Number.isFinite(expiryBound)?localDate(new Date(expiryBound).toISOString()):undefined} onChange={e=>setExpiry(e.target.value)}/></label>
 <button type="submit" disabled={!expiryValid||!scopes.length||!agentValid||!reviewerValid||selectedAccount?.status!=='active'||scopes.some(code=>!eligible.some(e=>e.product_code===code))} className="rounded-lg bg-violet-700 text-white px-4 py-2 font-medium disabled:opacity-50">{rotate?'Rotate credential':accessMode==='production'?'Generate live API key':'Generate API key (test)'}</button> {rotate&&<button type="button" className={button} onClick={()=>setRotate(null)}>Cancel rotation</button>}</fieldset></form>
 {secret&&<div className="border rounded p-3"><p>Copy this credential now. It cannot be retrieved again.</p>{issuedAgent&&<p className="text-sm">Dedicated agent ID: {issuedAgent} · Review only</p>}{issuedReviewer&&<p className="text-sm">Dedicated reviewer ID: {issuedReviewer} · Evidence verification only</p>}<input aria-label="New credential" readOnly value={secret} className={field} autoComplete="off"/><button className={button} onClick={()=>void navigator.clipboard.writeText(secret).catch(()=>setError('Copy failed; select the credential manually.'))}>Copy</button> <button className={button} onClick={()=>setSecret('')}>Dismiss permanently</button></div>}
 <h3 className="font-semibold">Credentials</h3>
 {data.keys.filter(k=>!account||k.account_id===account).map(k=><div key={k.id} className="border-b py-2 break-all"><p>{name(k.account_id)} · {k.id}</p>{agentGrants.filter(g=>g.key_id===k.id).map(g=><p key={g.agent_id} className="text-sm text-violet-800">Agent: {g.agent_name} · {g.action_code} · review only</p>)}{reviewerGrants.filter(g=>g.key_id===k.id).map(g=><p key={g.reviewer_id} className="text-sm text-violet-800">Reviewer: {g.reviewer_name} · evidence verification only</p>)}<p>{k.revoked_at?'Revoked':new Date(k.expires_at)<=new Date()?'Expired':'Not revoked'} · Expires {k.expires_at}</p><p>{data.scopes.filter(s=>s.key_id===k.id).map(s=>s.product_code).join(', ')}</p>{!k.revoked_at&&<><button disabled={busy||!!secret||reviewerGrants.some(g=>g.key_id===k.id)} className={button} onClick={()=>{selectAccount(k.account_id);setRotate(k.id);const grant=agentGrants.find(g=>g.key_id===k.id);if(grant){setAgentMode(true);setAgent({agent_name:grant.agent_name,action_code:grant.action_code,category:grant.category,max_amount_minor:String(grant.max_amount_minor),currency:grant.currency,authority_reference:grant.authority_reference});}setScopes(data.scopes.filter(s=>s.key_id===k.id&&PUBLIC_API_CODES.has(s.product_code)&&eligible.some(e=>e.product_code===s.product_code)).map(s=>s.product_code));}}>Rotate</button> <button disabled={busy} className={button} onClick={()=>{if(window.confirm('Revoke this credential permanently?'))void run(()=>rpc('enterprise_api_admin_revoke',{p_key:k.id}));}}>Revoke</button></>}</div>)}
 </div>}
 {view==='commercial'&&<EnterpriseApiCommercial products={data.products.filter(p=>PUBLIC_API_CODES.has(p.code))} accounts={accounts} contracts={contracts} />}
 {view==='test'&&<div className="space-y-4"><h3 className="font-semibold">Internal API acceptance test</h3><p className="text-sm">Use an isolated internal customer and a short-lived Decision Ledger key. Do not activate real customer access for testing.</p><ol className="list-decimal pl-5 space-y-2 text-sm"><li>Confirm approved product availability.</li><li>Configure customer access and save the rate limit separately.</li><li>Generate a restricted key and copy it securely.</li><li>Use the developer explorer or terminal to test Decision Ledger. Revoke the key and remove temporary access afterwards.</li></ol><a className="text-violet-700 underline" href="https://api.poddleme.com/developers/" target="_blank" rel="noopener noreferrer">Open API explorer and examples</a><p className="text-sm">HTTP 401 indicates authorization failure; HTTP 200 indicates a successful response. Other responses require investigation.</p></div>}
 {view==='developers'&&account&&<EnterpriseApiDevelopers key={account} account={account} />}
 {view==='monitor'&&<div className="space-y-5">
 <nav aria-label="Monitoring sections" className="flex flex-wrap gap-2">{[['usage','Request usage'],['costs','Provider costs'],['economics','Unit economics'],['execution','Execution health'],['credits','Credits']].map(([id,label])=><button key={id} className={button} aria-current={monitorView===id?'page':undefined} onClick={()=>setMonitorView(id)}>{label}</button>)}</nav>
 {monitorView==='costs'&&<EnterpriseApiCosts accounts={accounts} />}
 {monitorView==='economics'&&<EnterpriseApiEconomics accounts={accounts} />}
 {monitorView==='execution'&&<EnterpriseApiExecution accounts={accounts} />}
 {monitorView==='credits'&&<EnterpriseApiCredits accounts={accounts} />}
 {monitorView==='usage'&&<div className="space-y-2">
 <h3 className="font-semibold">Recent usage</h3>
 {data.usage.map(u=><div key={u.account_id+u.product_code+u.period_start}>{name(u.account_id)} · {u.product_code} · {u.period_start} · {u.consumed}</div>)}
 </div>}
 </div>}
 </>}
 </section>;
}

type SuiteRow={suite_code:string;product_code:string};
function SuiteSetup({account,accounts,contracts,data,busy,run,rpc,onKeys}:{account:string;accounts:Account[];contracts:Contract[];data:Snapshot;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>;rpc:(name:string,args:Record<string,unknown>)=>Promise<void>;onKeys:()=>void}){
 const [catalog,setCatalog]=useState<SuiteRow[]>([]);
 const [failure,setFailure]=useState('');
 const [contract,setContract]=useState('');
 const [selected,setSelected]=useState<string[]>([]);
 const [limit,setLimit]=useState('1000');
 const [rate,setRate]=useState('30');
 const [from,setFrom]=useState('');
 const [until,setUntil]=useState('');
 useEffect(()=>{let active=true;void supabase.rpc('enterprise_api_admin_suites').then(({data,error})=>{if(!active)return;if(error||!Array.isArray(data))setFailure('Unable to load suite catalogue.');else setCatalog(data as SuiteRow[]);});return()=>{active=false;};},[]);
 const groups=API_SUITES;
 const choose=(id:string)=>{setContract(id);const existing=data.entitlements.filter(e=>e.account_id===account&&e.contract_id===id&&e.enabled);setSelected(existing.map(e=>e.product_code));const c=contracts.find(c=>c.id===id);setLimit(String(existing[0]?.monthly_limit??1000));setRate(String(existing[0]?.requests_per_minute??30));setFrom(existing[0]?localDate(existing[0].valid_from):c?.start_date?localDate(c.start_date+'T00:00:00Z'):'');setUntil(existing[0]?localDate(existing[0].valid_until):c?.end_date?localDate(new Date(Date.parse(c.end_date+'T00:00:00Z')+86400000).toISOString()):'');};
 useEffect(()=>{if(!contract){const active=contracts.filter(c=>c.account_id===account&&c.status==='active');if(active.length===1)choose(active[0].id);}},[account,contracts,contract]);
 const legacy=selected.filter(c=>!PUBLIC_API_CODES.has(c));
 const saved=data.entitlements.filter(e=>e.account_id===account&&e.contract_id===contract&&e.enabled&&PUBLIC_API_CODES.has(e.product_code)).map(e=>e.product_code).sort().join(',');
 const selectionDirty=selected.filter(c=>PUBLIC_API_CODES.has(c)).sort().join(',')!==saved;
 const available=(code:string)=>data.products.some(p=>p.code===code&&p.enabled&&p.runtime_ready);
 const valid=!!contract&&accounts.some(a=>a.id===account&&a.status==='active')&&contracts.some(c=>c.id===contract&&c.account_id===account&&c.status==='active')&&Number.isSafeInteger(Number(limit))&&Number(limit)>0&&Number.isInteger(Number(rate))&&Number(rate)>=1&&Number(rate)<=10000&&Number.isFinite(Date.parse(from))&&Date.parse(until)>Date.parse(from)&&selected.filter(c=>PUBLIC_API_CODES.has(c)).every(available)&&catalog.length>0;
 return <form className="space-y-4 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();if(!valid||busy)return;if(!window.confirm('Replace this contract’s capability selection and apply the entered limits and dates to every selected capability?'))return;void run(()=>rpc('enterprise_api_admin_allocate_public_suites',{p_account:account,p_contract:contract,p_suites:[],p_include:selected.filter(c=>PUBLIC_API_CODES.has(c)),p_exclude:[],p_limit:Number(limit),p_rate:Number(rate),p_from:new Date(from).toISOString(),p_until:new Date(until).toISOString()}));}}>
 <h3 className="font-semibold">Allocate enterprise suites</h3><p className="text-sm text-slate-600">Choose a contract, select suites or individual capabilities, then save once. Limits and dates apply to all selected capabilities.</p>
 {failure&&<p role="alert">{failure}</p>}
 <fieldset disabled={busy} className="space-y-4">
 <label className="block">Contract<select className={field} required value={contract} onChange={e=>choose(e.target.value)}><option value="">Select contract</option>{contracts.filter(c=>c.account_id===account).map(c=><option key={c.id} value={c.id}>{c.status} · {c.start_date} to {c.end_date} · {c.id.slice(0,8)}</option>)}</select></label>
 {contract&&<><div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>setSelected(Array.from(new Set([...legacy,...catalog.map(x=>x.product_code).filter(c=>PUBLIC_API_CODES.has(c)&&available(c))])))}>Select all available</button><button type="button" className={button} onClick={()=>setSelected(legacy)}>Clear all</button><span>{selected.filter(c=>PUBLIC_API_CODES.has(c)).length} public capabilities selected</span><span className={'text-sm font-medium '+(selectionDirty?'text-amber-700':'text-emerald-700')}>{selectionDirty?'Unsaved selection':'Saved selection'}</span></div>
 {groups.map(g=>{const codes:string[]=g.codes.filter(c=>catalog.some(x=>x.suite_code===g.id&&x.product_code===c));const ready=codes.filter(available);const state=suiteSelection(codes,selected);const count=codes.filter(c=>selected.includes(c)).length;return <div key={g.id} className={'rounded-lg border p-3 space-y-2 '+(count?'border-violet-500 bg-violet-50':'border-slate-200')}><label className="flex items-center gap-2 cursor-pointer font-semibold"><input type="checkbox" ref={el=>{if(el)el.indeterminate=state.partial;}} disabled={!ready.length} checked={state.checked} onChange={()=>setSelected(old=>ready.every(c=>old.includes(c))?old.filter(c=>!codes.includes(c)):Array.from(new Set([...old,...ready])))}/> {g.name}<span className="ml-auto text-xs font-medium text-violet-800">{state.checked?'Selected':count?'Partially selected':'Not selected'} · {count}/{codes.length}</span></label>{codes.map(c=><label key={c} className="block pl-5 text-sm"><input type="checkbox" disabled={!available(c)&&!selected.includes(c)} checked={selected.includes(c)} onChange={e=>setSelected(old=>e.target.checked?Array.from(new Set([...old,c])):old.filter(x=>x!==c))}/> {data.products.find(p=>p.code===c)?.display_name||c}{!available(c)&&' (unavailable)'}</label>)}</div>;})}
 {legacy.length>0&&<div className="rounded-lg border p-3 text-sm"><strong>Existing legacy entitlements (preserved)</strong><p>These are not separately callable API routes. They are retained, not automatically converted to broader access.</p><ul>{legacy.map(c=><li key={c}>{data.products.find(p=>p.code===c)?.display_name||c}</li>)}</ul></div>}

 <div className="grid gap-3 sm:grid-cols-2"><label>Monthly requests per capability<input required type="number" min="1" className={field} value={limit} onChange={e=>setLimit(e.target.value)}/></label><label>Requests per minute<input required type="number" min="1" max="10000" className={field} value={rate} onChange={e=>setRate(e.target.value)}/></label><label>Valid from (local time)<input required type="datetime-local" className={field} value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Valid until (local time)<input required type="datetime-local" className={field} value={until} onChange={e=>setUntil(e.target.value)}/></label></div>
 <button type="submit" disabled={!valid||busy} className="rounded-lg bg-violet-700 text-white px-4 py-2 disabled:opacity-50">Save enterprise configuration</button></>}
 </fieldset><button type="button" className={button} disabled={busy} onClick={onKeys}>Continue to API credentials</button></form>;
}
