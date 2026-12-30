import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import EnterpriseWorkspace from '../components/developer/EnterpriseWorkspace';
import type { DeveloperAccount, DeveloperKey } from '../components/developer/types';

const portal = 'https://api.poddleme.com/developers/';
const button = 'inline-flex items-center rounded-lg px-4 py-2.5 font-semibold text-sm bg-violet-700 text-white';

export default function EnterpriseDeveloper({embedded=false}:{embedded?:boolean}){
 const [keys,setKeys]=useState<DeveloperKey[]>([]);
 const [accounts,setAccounts]=useState<DeveloperAccount[]>([]);
 const [error,setError]=useState(false);
 const [busy,setBusy]=useState(true);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setBusy(true);setError(false);setAccounts([]);setKeys([]);
  void (async()=>{try{
   const [a,k]=await Promise.all([supabase.rpc('enterprise_api_developer_snapshot'),supabase.rpc('enterprise_api_developer_keys')]);
   if(a.error||k.error||!Array.isArray(a.data)||!Array.isArray(k.data))throw new Error('Unavailable');
   if(active){setAccounts(a.data as DeveloperAccount[]);setKeys(k.data as DeveloperKey[]);}
  }catch{if(active)setError(true);}finally{if(active)setBusy(false);}})();
  return()=>{active=false;};
 },[revision]);
 return <section className="mx-auto max-w-6xl p-4 sm:p-8 space-y-6 text-slate-900">
  <header className="flex items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">Enterprise API</h1><p className="mt-1 text-slate-600">Connect Poddle to your own applications.</p></div>{!embedded&&<a href="/">Back to Poddle</a>}</header>
  {busy?<p role="status">Checking your access…</p>:error?<div role="alert" className="rounded-xl border p-5 space-y-3"><h2 className="font-semibold">We couldn’t check your access.</h2><button className={button} onClick={()=>setRevision(n=>n+1)}>Try again</button></div>:accounts.length===0?
   <div className="rounded-xl border bg-white p-6 space-y-4"><h2 className="text-lg font-semibold">Your API access is not activated</h2><p>Ask your Poddle account representative to enable access for your organization. Already have an API key? You can use the API without an app account.</p><div className="flex flex-wrap gap-3"><a className={button} href="mailto:support@poddleme.com?subject=Enterprise%20API%20access">Request access</a><a className="rounded-lg border px-4 py-2.5 text-sm" href={portal}>Open developer guide</a></div><p className="text-sm text-slate-600">You can explore the capability catalogue, documentation and onboarding below while you wait.</p></div>:
   <EnterpriseWorkspace accounts={accounts} keys={keys} embedded={embedded} onRefresh={()=>setRevision(n=>n+1)}/>
  }
 </section>
}
