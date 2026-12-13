import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import EnterpriseApiCredits from './EnterpriseApiCredits';
import EnterpriseApiExecution from './EnterpriseApiExecution';
import EnterpriseApiEconomics from './EnterpriseApiEconomics';
import EnterpriseApiDevelopers from './EnterpriseApiDevelopers';
import EnterpriseApiCosts from './EnterpriseApiCosts';
import EnterpriseApiCommercial from './EnterpriseApiCommercial';

type Product = {code:string; enabled:boolean; family:string; display_name:string; runtime_ready:boolean};
type Credential = {id:string; account_id:string; expires_at:string; revoked_at:string|null};
type Entitlement = {account_id:string; contract_id:string; product_code:string; enabled:boolean; monthly_limit:number; requests_per_minute:number; valid_from:string; valid_until:string};
type Snapshot = {products:Product[]; keys:Credential[]; entitlements:Entitlement[]; scopes:{key_id:string; product_code:string}[]; usage:{account_id:string; product_code:string; period_start:string; consumed:number}[]};
type Account = {id:string; legal_company_name:string; status:string};
type Contract = {id:string; account_id:string; status:string; start_date:string|null; end_date:string|null};
const field='rounded border border-slate-300 p-2 w-full';
const button='rounded border px-3 py-2 disabled:opacity-50';
const localDate=(s:string)=>{const d=new Date(s);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
export default function EnterpriseApi() {
 const [data,setData]=useState<Snapshot|null>(null);
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [contracts,setContracts]=useState<Contract[]>([]);
 const [account,setAccount]=useState('');
 const [contract,setContract]=useState('');
 const [product,setProduct]=useState('');
 const [limit,setLimit]=useState('1000');
 const [rate,setRate]=useState('30');
 const [from,setFrom]=useState('');
 const [until,setUntil]=useState('');
 const [enabled,setEnabled]=useState(false);
 const [scopes,setScopes]=useState<string[]>([]);
 const [expiry,setExpiry]=useState('');
 const [rotate,setRotate]=useState<string|null>(null);
 const [secret,setSecret]=useState('');
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 async function load() {
  const [s,a,c]=await Promise.all([supabase.rpc('enterprise_api_admin_snapshot'),supabase.from('enterprise_accounts').select('id,legal_company_name,status').order('legal_company_name'),supabase.from('enterprise_contracts').select('id,account_id,status,start_date,end_date')]);
  if(s.error||a.error||c.error){setData(null);throw new Error('Unable to load API administration.');}
  const snapshot=s.data as Snapshot;setData({...snapshot,products:snapshot.products.filter(p=>p.code!=="war_room_synthesis")});setAccounts(a.data as Account[]);setContracts(c.data as Contract[]);
 }
 useEffect(()=>{void load().catch(()=>setError('Unable to load API administration.'));},[]);
 async function run(action:()=>Promise<void>) {
  setBusy(true);setError('');setNotice('');
  try {await action();setNotice('Action completed.');try{await load();}catch{setError('Action completed, but refresh failed.');}}
  catch {setError('Action failed. Verify the current account, contract and permissions.');}
  finally {setBusy(false);}
 }
 async function rpc(name:string,args:Record<string,unknown>) {const {error}=await supabase.rpc(name,args);if(error)throw error;}
 function selectAccount(id:string){setAccount(id);setContract('');setProduct('');setRate('30');setScopes([]);setRotate(null);setSecret('');setEnabled(false);setFrom('');setUntil('');}
 function edit(e:Entitlement){selectAccount(e.account_id);setContract(e.contract_id);setProduct(e.product_code);setLimit(String(e.monthly_limit));setRate(String(e.requests_per_minute??30));setFrom(localDate(e.valid_from));setUntil(localDate(e.valid_until));setEnabled(e.enabled);}
 const eligible=(data?.entitlements||[]).filter(e=>e.account_id===account&&e.enabled&&new Date(e.valid_from)<=new Date()&&new Date(e.valid_until)>new Date()&&data?.products.some(p=>p.code===e.product_code&&p.enabled));
 const name=(id:string)=>accounts.find(a=>a.id===id)?.legal_company_name||id;
 return <section className="space-y-5 rounded-xl bg-white p-6 text-slate-900">
 <h2 className="text-xl font-bold">Enterprise API</h2>
 <p className="text-sm text-slate-600">Manage API products, contractual access and credentials independently of application licences.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <button disabled={busy} onClick={()=>void run(async()=>{})} className={button}>Refresh</button>
 {!data&&!error&&<p>Loading…</p>}
 {data&&<>
 <h3 className="font-semibold">Products</h3>
 {data.products.map(p=><div key={p.code} className="flex items-center justify-between border-b py-2"><span>{p.display_name || p.code} · {p.family} — {!p.runtime_ready?'Not ready':p.enabled?'Enabled':'Disabled'}</span><button disabled={busy||!p.runtime_ready} className={button} onClick={()=>{if(window.confirm('Change global product availability?'))void run(()=>rpc('enterprise_api_admin_set_product',{p_code:p.code,p_enabled:!p.enabled}));}}>{p.enabled?'Disable':'Enable'}</button></div>)}
 <label className="block">Customer<select className={field} disabled={busy} value={account} onChange={e=>selectAccount(e.target.value)}><option value="">Select customer</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.legal_company_name} ({a.status})</option>)}</select></label>
 <h3 className="font-semibold">Configure customer entitlement</h3>
 <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(!Number.isSafeInteger(Number(limit))||Number(limit)<1||new Date(until)<=new Date(from)){setError('Enter a positive integer quota and valid date range.');return;}void run(()=>rpc('enterprise_api_admin_set_entitlement',{p_account:account,p_contract:contract,p_product:product,p_enabled:enabled,p_limit:Number(limit),p_from:new Date(from).toISOString(),p_until:new Date(until).toISOString()}));}}>
 <fieldset disabled={busy||!account} className="space-y-3">
 <label className="block">Contract<select required className={field} value={contract} onChange={e=>setContract(e.target.value)}><option value="">Select contract</option>{contracts.filter(c=>c.account_id===account).map(c=><option key={c.id} value={c.id}>{c.status} · {c.start_date||'No start'} to {c.end_date||'No end'} · {c.id.slice(0,8)}</option>)}</select></label>
 <label className="block">Product<select required className={field} value={product} onChange={e=>{setProduct(e.target.value);setRate(String(data.entitlements.find(x=>x.account_id===account&&x.product_code===e.target.value)?.requests_per_minute??30));}}><option value="">Select product</option>{data.products.map(p=><option key={p.code} value={p.code}>{p.display_name || p.code} {!p.runtime_ready?'(planned)':''}</option>)}</select></label>
 <label className="block">Monthly requests<input required type="number" min="1" step="1" className={field} value={limit} onChange={e=>setLimit(e.target.value)}/></label>
 <label className="block">Valid from (local time)<input required type="datetime-local" className={field} value={from} onChange={e=>setFrom(e.target.value)}/></label>
 <label className="block">Valid until (local time)<input required type="datetime-local" className={field} value={until} onChange={e=>setUntil(e.target.value)}/></label>
 <label><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> Enable entitlement</label>
 <div><button className={button} type="submit">Save entitlement</button></div></fieldset></form>
 {data.entitlements.filter(e=>!account||e.account_id===account).map(e=><div key={e.account_id+e.product_code} className="border-b py-2">{name(e.account_id)} · {e.product_code} · {e.enabled?'Enabled':'Disabled'} · {e.monthly_limit}/month · {e.requests_per_minute??30}/minute <button disabled={busy} className={button} onClick={()=>edit(e)}>Edit</button></div>)}
 <h3 className="font-semibold">Customer rate limit</h3>
 <form className="space-y-2" onSubmit={e=>{e.preventDefault();const n=Number(rate);if(!Number.isInteger(n)||n<1||n>10000||!account||!product)return;void run(()=>rpc('enterprise_api_admin_set_rate',{p_account:account,p_product:product,p_rate:n}));}}>
 <p className="text-sm">Select a customer and product above. Changes apply to an existing entitlement.</p>
 <label className="block">Requests per minute<input className={field} type="number" min="1" max="10000" step="1" required value={rate} onChange={e=>setRate(e.target.value)}/></label>
 <button className={button} disabled={busy||!data.entitlements.some(e=>e.account_id===account&&e.product_code===product)} type="submit">Save rate limit</button></form>
 <h3 className="font-semibold">Issue or rotate credential</h3>
 <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(secret||!scopes.length||!expiry)return;if(rotate&&!window.confirm('Rotate and immediately revoke the old key?'))return;void run(async()=>{const {data,error}=await supabase.functions.invoke('enterprise-api-admin-credential',{body:{account_id:account,products:scopes,expires_at:new Date(expiry).toISOString(),rotate_key_id:rotate}});if(error||typeof data?.credential!=='string')throw new Error('Issuance failed');setSecret(data.credential);setRotate(null);});}}>
 <fieldset disabled={busy||!account||!!secret} className="space-y-2"><p>{rotate?'Rotating '+rotate:'New credential'}</p>
 {eligible.map(e=><label key={e.product_code} className="block"><input type="checkbox" checked={scopes.includes(e.product_code)} onChange={v=>setScopes(old=>v.target.checked?[...old,e.product_code]:old.filter(x=>x!==e.product_code))}/> {e.product_code}</label>)}
 <label className="block">Expires (local time)<input required type="datetime-local" className={field} value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
 <button type="submit" disabled={!scopes.length} className={button}>{rotate?'Rotate credential':'Issue credential'}</button> {rotate&&<button type="button" className={button} onClick={()=>setRotate(null)}>Cancel rotation</button>}</fieldset></form>
 {secret&&<div className="border rounded p-3"><p>Copy this credential now. It cannot be retrieved again.</p><input aria-label="New credential" readOnly value={secret} className={field} autoComplete="off"/><button className={button} onClick={()=>void navigator.clipboard.writeText(secret).catch(()=>setError('Copy failed; select the credential manually.'))}>Copy</button> <button className={button} onClick={()=>setSecret('')}>Dismiss permanently</button></div>}
 <h3 className="font-semibold">Credentials</h3>
 {data.keys.filter(k=>!account||k.account_id===account).map(k=><div key={k.id} className="border-b py-2 break-all"><p>{name(k.account_id)} · {k.id}</p><p>{k.revoked_at?'Revoked':new Date(k.expires_at)<=new Date()?'Expired':'Not revoked'} · Expires {k.expires_at}</p><p>{data.scopes.filter(s=>s.key_id===k.id).map(s=>s.product_code).join(', ')}</p>{!k.revoked_at&&<><button disabled={busy||!!secret} className={button} onClick={()=>{selectAccount(k.account_id);setRotate(k.id);setScopes(data.scopes.filter(s=>s.key_id===k.id).map(s=>s.product_code));}}>Rotate</button> <button disabled={busy} className={button} onClick={()=>{if(window.confirm('Revoke this credential permanently?'))void run(()=>rpc('enterprise_api_admin_revoke',{p_key:k.id}));}}>Revoke</button></>}</div>)}
 <EnterpriseApiCommercial products={data.products} accounts={accounts} contracts={contracts} />
 <EnterpriseApiCosts accounts={accounts} />
 <EnterpriseApiDevelopers accounts={accounts} />
 <EnterpriseApiEconomics accounts={accounts} />
 <EnterpriseApiExecution accounts={accounts} />
 <EnterpriseApiCredits accounts={accounts} />
 <h3 className="font-semibold">Recent usage</h3>
 {data.usage.filter(u=>!account||u.account_id===account).map(u=><div key={u.account_id+u.product_code+u.period_start}>{name(u.account_id)} · {u.product_code} · {u.period_start} · {u.consumed}</div>)}
 </>}
 </section>;
}
