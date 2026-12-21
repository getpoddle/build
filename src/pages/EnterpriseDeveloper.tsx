import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type Account = { account_id:string; company:string; products:{code:string;name:string;monthly_limit:number;requests_per_minute:number;consumed:number;available:boolean}[] };
type Key = {account_id:string;id:string;expires_at:string;revoked_at:string|null;available:boolean;products:string[]};

const portal = 'https://api.poddleme.com/developers/';
const button = 'inline-flex items-center rounded-lg px-4 py-2.5 font-semibold text-sm bg-violet-700 text-white';

export default function EnterpriseDeveloper({embedded=false}:{embedded?:boolean}){
 const [keys,setKeys]=useState<Key[]>([]);
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [error,setError]=useState(false);
 const [busy,setBusy]=useState(true);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setBusy(true);setError(false);setAccounts([]);setKeys([]);
  void (async()=>{try{
   const [a,k]=await Promise.all([supabase.rpc('enterprise_api_developer_snapshot'),supabase.rpc('enterprise_api_developer_keys')]);
   if(a.error||k.error||!Array.isArray(a.data)||!Array.isArray(k.data))throw new Error('Unavailable');
   if(active){setAccounts(a.data as Account[]);setKeys(k.data as Key[]);}
  }catch{if(active)setError(true);}finally{if(active)setBusy(false);}})();
  return()=>{active=false;};
 },[revision]);
 return <section className="mx-auto max-w-4xl p-4 sm:p-8 space-y-6 text-slate-900">
  <header className="flex items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">Enterprise API</h1><p className="mt-1 text-slate-600">Connect Poddle to your own applications.</p></div>{!embedded&&<a href="/">Back to Poddle</a>}</header>
  {busy?<p role="status">Checking your access…</p>:error?<div role="alert" className="rounded-xl border p-5 space-y-3"><h2 className="font-semibold">We couldn’t check your access.</h2><button className={button} onClick={()=>setRevision(n=>n+1)}>Try again</button></div>:accounts.length===0?
   <div className="rounded-xl border bg-white p-6 space-y-4"><h2 className="text-lg font-semibold">Your API access is not activated</h2><p>Ask your Poddle account representative to enable access for your organization. Already have an API key? You can use the API without an app account.</p><div className="flex flex-wrap gap-3"><a className={button} href="mailto:support@poddleme.com?subject=Enterprise%20API%20access">Request access</a><a className="rounded-lg border px-4 py-2.5 text-sm" href={portal}>Open developer guide</a></div></div>:
   accounts.map(a=>{
    const ready=a.products.filter(p=>p.available);
    const credentials=keys.filter(k=>k.account_id===a.account_id);
    const active=credentials.filter(k=>k.available&&!k.revoked_at&&Date.parse(k.expires_at)>Date.now());
    return <article className="rounded-xl border bg-white p-5 sm:p-6 space-y-5" key={a.account_id}>
     <div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="text-lg font-semibold">{a.company}</h2><span className={'rounded-full px-3 py-1 text-sm font-medium '+(ready.length&&active.length?'bg-emerald-50 text-emerald-800':'bg-amber-50 text-amber-800')}>{ready.length&&active.length?'API access configured':ready.length?'API key needed':'Access not active'}</span></div>
     <p className="text-sm text-slate-600">{ready.length&&active.length?'Your organization has available features and an eligible key. Use a securely issued test key to try a decision.':ready.length?'Your features are ready. Ask your administrator for an API key.':'Your administrator needs to configure active API features.'}</p>
     <div className="flex flex-wrap gap-3"><a className={button} href={portal+'#workflow'}>Try a decision</a><a className="rounded-lg border px-4 py-2.5 text-sm" href={portal+'openapi.json'}>API reference</a></div>
     <div><h3 className="font-semibold mb-3">Available features</h3>{!ready.length?<p className="text-sm text-slate-600">No active features yet.</p>:<ul className="grid gap-2 sm:grid-cols-2">{ready.map(p=><li className="rounded-lg border px-3 py-2 text-sm" key={p.code}>{p.name}</li>)}</ul>}</div>
     <details className="border-t pt-3"><summary className="cursor-pointer font-medium">Usage and API keys</summary><div className="space-y-3 mt-3">{ready.map(p=><p key={p.code} className="text-sm">{p.name}: {p.consumed.toLocaleString()} / {p.monthly_limit.toLocaleString()} requests this month</p>)}{credentials.map(k=><p key={k.id} className="text-sm break-all">Key ending {k.id.slice(-8)} · {k.revoked_at?'Revoked':Date.parse(k.expires_at)<=Date.now()?'Expired':k.available?'Eligible':'Unavailable'} · Expires {new Date(k.expires_at).toLocaleDateString()}</p>)}<p className="text-sm text-slate-600">Keys are issued by your administrator and never displayed here.</p></div></details>
    </article>;
   })}
 </section>
}
