import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

type Product = {code:string; enabled:boolean};
type Credential = {id:string; account_id:string; expires_at:string; revoked_at:string|null};
type Snapshot = {products:Product[]; keys:Credential[]; entitlements:{account_id:string; product_code:string; enabled:boolean; monthly_limit:number}[]; usage:{account_id:string; product_code:string; period_start:string; consumed:number}[]};
export default function EnterpriseApi() {
 const [data,setData]=useState<Snapshot|null>(null);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 async function load() {
  const {data,error}=await supabase.rpc('enterprise_api_admin_snapshot');
  if(error) {setData(null);setError('Unable to load API administration.');return;}
  setData(data as Snapshot);setError('');
 }
 useEffect(()=>{void load();},[]);
 async function mutate(name:string,args:Record<string,unknown>) {
  setBusy(true);setError('');
  try {const {error}=await supabase.rpc(name,args);if(error)throw error;await load();}
  catch {setError('Action failed. Refresh and verify current status.');}
  finally {setBusy(false);}
 }
 return <section className="space-y-5 rounded-xl bg-white p-6 text-slate-900">
 <h2 className="text-xl font-bold">Enterprise API</h2>
 <p className="text-sm text-slate-600">Manage API products, contractual access and credentials independently of application licences.</p>
 {error && <p role="alert" className="text-red-700">{error}</p>}
 <button disabled={busy} onClick={()=>void load()} className="rounded border px-3 py-2">Refresh</button>
 {!data && !error && <p>Loading…</p>}
 {data && <>
 <h3 className="font-semibold">Products</h3>
 {data.products.map(p=><div key={p.code} className="flex items-center justify-between border-b py-2"><span>{p.code} — {p.enabled?'Enabled':'Disabled'}</span><button disabled={busy} className="rounded border px-3 py-1" onClick={()=>{if(window.confirm('Change global product availability?'))void mutate('enterprise_api_admin_set_product',{p_code:p.code,p_enabled:!p.enabled});}}>{p.enabled?'Disable':'Enable'}</button></div>)}
 <h3 className="font-semibold">Customer entitlements</h3>
 {data.entitlements.length===0 && <p>No API entitlements configured.</p>}
 {data.entitlements.map(e=><div key={e.account_id+e.product_code} className="border-b py-2 break-all">{e.account_id} · {e.product_code} · {e.enabled?'Enabled':'Disabled'} · {e.monthly_limit} requests/month</div>)}
 <h3 className="font-semibold">Credentials</h3>
 {data.keys.length===0 && <p>No credentials issued.</p>}
 {data.keys.map(k=><div key={k.id} className="border-b py-2 break-all"><p>{k.id} · Account {k.account_id}</p><p>{k.revoked_at?'Revoked':new Date(k.expires_at)<=new Date()?'Expired':'Not revoked'} · Expires {k.expires_at}</p>{!k.revoked_at && <button disabled={busy} className="rounded border px-3 py-1" onClick={()=>{if(window.confirm('Revoke this credential permanently?'))void mutate('enterprise_api_admin_revoke',{p_key:k.id});}}>Revoke</button>}</div>)}
 <h3 className="font-semibold">Recent usage</h3>
 {data.usage.length===0 && <p>No usage recorded.</p>}
 {data.usage.map(u=><div key={u.account_id+u.product_code+u.period_start} className="border-b py-2 break-all">{u.account_id} · {u.product_code} · {u.period_start} · {u.consumed}</div>)}
 </>}
 </section>;
}
