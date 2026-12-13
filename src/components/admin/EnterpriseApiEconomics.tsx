import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
type Row={account_id:string;product_code:string;contract_id:string;currency:string|null;annual_price_minor:number|null;monthly_quoted_usd:number|null;estimated_usd:number|null;unpriced_calls:number;recorded_calls:number};
export default function EnterpriseApiEconomics({accounts}:{accounts:{id:string;legal_company_name:string}[]}){
 const [rows,setRows]=useState<Row[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 async function load(){setBusy(true);setError('');try{const {data,error}=await supabase.rpc('enterprise_api_admin_economics');if(error)throw error;setRows((data||[]) as Row[]);}catch{setError('Unable to load commercial estimates.');}finally{setBusy(false);}}
 useEffect(()=>{void load();},[]);
 const money=(v:number|null)=>v===null?'Unknown':Number(v).toFixed(2);
 return <section className="space-y-3 border rounded p-4"><h3 className="font-semibold">Customer API economics</h3><p className="text-sm">Active entitlements. Monthly equivalent of negotiated annual USD quotes versus recorded month-to-date AI costs. Not recognized revenue, profit or a complete cost statement. Bundle revenue is not allocated.</p><button disabled={busy} className="border rounded px-3 py-2" onClick={()=>void load()}>Refresh estimates</button>{error&&<p role="alert">{error}</p>}
 <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Customer','Product','Annual negotiated quote','Monthly USD equivalent','Recorded AI cost USD','Unpriced calls'].map(h=><th key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.account_id+':'+r.product_code} className="border-t"><td>{accounts.find(a=>a.id===r.account_id)?.legal_company_name||r.account_id}</td><td>{r.product_code}</td><td>{r.annual_price_minor===null?'Not configured':r.currency+' '+(Number(r.annual_price_minor)/100).toFixed(2)}</td><td>{money(r.monthly_quoted_usd)}</td><td>{money(r.estimated_usd)}</td><td>{r.unpriced_calls}</td></tr>)}</tbody></table></div></section>;
}
