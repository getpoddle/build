import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
type Product={code:string;display_name:string;family:string;runtime_ready:boolean};
type Account={id:string;legal_company_name:string};
type Contract={id:string;account_id:string;status:string};
type Price={product_code:string;currency:string;annual_price_minor:number;account_id?:string;contract_id?:string};
type Bundle={id:string;name:string;currency:string;annual_price_minor:number;products:string[]};
type Snapshot={prices:Price[];negotiated:Price[];bundles:Bundle[]};
const field='rounded border border-slate-300 p-2 w-full';
const button='rounded border px-3 py-2 disabled:opacity-50';
const currencies=['USD','EUR','GBP','CAD','AUD'];
function minor(value:string){if(!/^\d{1,12}(\.\d{1,2})?$/.test(value))throw new Error('Enter a nonnegative amount with at most two decimals.');const [whole,fraction='']=value.split('.');const result=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(!Number.isSafeInteger(result))throw new Error('Amount too large');return result;}
function money(p:{currency:string;annual_price_minor:number}){return new Intl.NumberFormat('en',{style:'currency',currency:p.currency}).format(p.annual_price_minor/100);}
export default function EnterpriseApiCommercial({products,accounts,contracts}:{products:Product[];accounts:Account[];contracts:Contract[]}){
 const [data,setData]=useState<Snapshot|null>(null);
 const [product,setProduct]=useState('');
 const [currency,setCurrency]=useState('USD');
 const [amount,setAmount]=useState('');
 const [account,setAccount]=useState('');
 const [contract,setContract]=useState('');
 const [bundleName,setBundleName]=useState('');
 const [bundleAmount,setBundleAmount]=useState('');
 const [bundleCurrency,setBundleCurrency]=useState('USD');
 const [selected,setSelected]=useState<string[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 async function load(){const {data,error}=await supabase.rpc('enterprise_api_commercial_snapshot');if(error)throw error;setData(data as Snapshot);}
 useEffect(()=>{void load().catch(()=>setError('Unable to load commercial configuration.'));},[]);
 async function save(name:string,args:()=>Record<string,unknown>){setBusy(true);setError('');setNotice('');try{const {error}=await supabase.rpc(name,args());if(error)throw error;setNotice('Saved.');try{await load();}catch{setError('Saved, but refresh failed.');}}catch{setError('Unable to save. Check the amount, selections and permissions.');}finally{setBusy(false);}}
 const productName=(code:string)=>products.find(p=>p.code===code)?.display_name||code;
 return <section className="space-y-4 border-t pt-5">
 <h3 className="text-lg font-semibold">API commercial configuration</h3>
 <p className="text-sm text-slate-600">Planning prices and bundles do not grant access or create invoices. Planned products cannot be activated until runtime-ready.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <button className={button} disabled={busy} onClick={()=>void load().catch(()=>setError('Refresh failed.'))}>Refresh commercial data</button>
 <form className="space-y-2" onSubmit={e=>{e.preventDefault();void save('enterprise_api_set_price',()=>({p_product:product,p_currency:currency,p_minor:minor(amount),p_account:account||null,p_contract:account?contract:null}));}}>
 <fieldset disabled={busy||!data} className="space-y-2"><legend className="font-semibold">Product pricing</legend>
 <label className="block">Product<select required className={field} value={product} onChange={e=>setProduct(e.target.value)}><option value="">Select product</option>{products.map(p=><option key={p.code} value={p.code}>{p.display_name||p.code}</option>)}</select></label>
 <label className="block">Pricing scope<select className={field} value={account} onChange={e=>{setAccount(e.target.value);setContract('');}}><option value="">Standard catalogue price</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.legal_company_name} — negotiated</option>)}</select></label>
 {account&&<label className="block">Contract<select required className={field} value={contract} onChange={e=>setContract(e.target.value)}><option value="">Select contract</option>{contracts.filter(c=>c.account_id===account).map(c=><option key={c.id} value={c.id}>{c.status} · {c.id.slice(0,8)}</option>)}</select></label>}
 <label className="block">Currency<select className={field} value={currency} onChange={e=>setCurrency(e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
 <label className="block">Annual price<input required inputMode="decimal" className={field} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
 <button className={button} type="submit">Save price</button></fieldset></form>
 <form className="space-y-2" onSubmit={e=>{e.preventDefault();void save('enterprise_api_save_bundle',()=>({p_name:bundleName.trim(),p_currency:bundleCurrency,p_minor:minor(bundleAmount),p_products:selected}));}}>
 <fieldset disabled={busy||!data} className="space-y-2"><legend className="font-semibold">Create custom API bundle</legend>
 <label className="block">Bundle name<input required maxLength={120} className={field} value={bundleName} onChange={e=>setBundleName(e.target.value)}/></label>
 {Array.from(new Set(products.map(p=>p.family))).map(f=><div key={f}><h4 className="font-medium">{f.replaceAll('_',' ')}</h4>{products.filter(p=>p.family===f).map(p=><label key={p.code} className="block"><input type="checkbox" checked={selected.includes(p.code)} onChange={e=>setSelected(old=>e.target.checked?[...old,p.code]:old.filter(x=>x!==p.code))}/> {p.display_name||p.code} {!p.runtime_ready&&'(planned)'}</label>)}</div>)}
 <label className="block">Currency<select className={field} value={bundleCurrency} onChange={e=>setBundleCurrency(e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
 <label className="block">Annual bundle price<input required inputMode="decimal" className={field} value={bundleAmount} onChange={e=>setBundleAmount(e.target.value)}/></label>
 <button type="submit" disabled={!selected.length} className={button}>Create bundle ({selected.length} products)</button></fieldset></form>
 {data&&<><h4 className="font-semibold">Catalogue prices</h4>{data.prices.map(p=><div key={p.product_code+p.currency}>{productName(p.product_code)} · {money(p)}/year</div>)}
 <h4 className="font-semibold">Negotiated prices</h4>{data.negotiated.map(p=><div key={p.account_id!+p.contract_id!+p.product_code}>{accounts.find(a=>a.id===p.account_id)?.legal_company_name||p.account_id} · Contract {p.contract_id?.slice(0,8)} · {productName(p.product_code)} · {money(p)}/year</div>)}
 <h4 className="font-semibold">Saved bundles</h4>{data.bundles.map(b=><div key={b.id} className="border rounded p-3"><strong>{b.name}</strong> · {money(b)}/year<p>{b.products.map(productName).join(', ')}</p></div>)}</>}
 </section>;
}
