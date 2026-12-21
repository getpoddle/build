import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { API_SUITES } from '../lib/enterpriseApiCatalogue';
type Product={code:string;name:string;available:boolean;monthly_limit:number;requests_per_minute:number;consumed:number;valid_until:string};
type Snapshot={products:Product[];active_keys:number};
export default function OrganizationApiSection({organizationId}:{organizationId:string}){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [error,setError]=useState(false);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setSnapshot(null);setError(false);void supabase.rpc('enterprise_api_organization_snapshot',{p_organization:organizationId}).then(({data,error})=>{if(!active)return;if(error||!data){setError(true);return;}setSnapshot(data as Snapshot);},()=>{if(active)setError(true);});return()=>{active=false;};},[organizationId,revision]);
 const available=snapshot?.products.some(p=>p.available);
 const status=error?'Unable to load':!snapshot?'Loading…':!snapshot.products.length?'Not activated':!available?'Unavailable':snapshot.active_keys?'Active':'Configured — awaiting credential';
 return <section className="mb-6 rounded-xl border p-5 space-y-4" style={{borderColor:'var(--app-border)',background:'var(--app-surface)'}}>
 <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Enterprise API</h2><span role="status" className={'text-xs border rounded-full px-3 py-1 '+(available&&snapshot?.active_keys?'text-emerald-600':'')}>{status}</span></div>
 {error&&<p role="alert">Could not load API access. <button className="underline" onClick={()=>setRevision(n=>n+1)}>Retry</button></p>}
 {snapshot&&!snapshot.products.length&&<p className="text-sm">Enterprise API access is available through your Poddle account representative.</p>}
 {snapshot&&snapshot.products.length>0&&<>
 <p className="text-sm">{snapshot.active_keys?String(snapshot.active_keys)+' active production credential(s)':'No active credential. Contact your Poddle account representative to issue a key.'}</p>
 {API_SUITES.map(s=>{const products=snapshot.products.filter(p=>(s.codes as readonly string[]).includes(p.code));return products.length>0&&<div key={s.id} className="rounded-lg border p-3 space-y-3" style={{borderColor:'var(--app-border)'}}><h3 className="font-semibold">{s.name}</h3>{products.map(p=><div key={p.code} className="space-y-1"><div className="flex justify-between gap-2"><span className="text-sm font-medium">{p.name}</span><span className="text-xs">{p.available?'Enabled':'Unavailable'}</span></div><p className="text-xs" style={{color:'var(--app-text-secondary)'}}>Monthly usage: {p.consumed} / {p.monthly_limit} · {p.requests_per_minute} requests/minute</p><progress className="w-full h-2" max={Math.max(1,p.monthly_limit)} value={Math.min(p.consumed,p.monthly_limit)} aria-label={p.name+' monthly usage'}/><p className="text-xs">Access expires {new Date(p.valid_until).toLocaleDateString()}</p></div>)}</div>;})}
 <a className="text-sm underline" href="/developers">API documentation</a>
 </>}
 </section>;
}
