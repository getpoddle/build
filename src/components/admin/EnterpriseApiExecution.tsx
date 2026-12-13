import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
type Row={account_id:string;product_code:string;reserved:number;completed:number;failed:number;running:number;missing_session:number;credited:number;mean_completed_seconds:number|null};
export default function EnterpriseApiExecution({accounts}:{accounts:{id:string;legal_company_name:string}[]}){
 const [rows,setRows]=useState<Row[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 async function load(){setBusy(true);setError('');try{const {data,error}=await supabase.rpc('enterprise_api_admin_execution_summary');if(error)throw error;setRows((data||[]) as Row[]);}catch{setError('Unable to load execution metrics.');}finally{setBusy(false);}}
 useEffect(()=>{void load();},[]);
 return <section className="space-y-3 border rounded p-4"><h3 className="font-semibold">API execution monitoring</h3><p className="text-sm">Current UTC month · combined War Room and Synthesis</p><button disabled={busy} className="border rounded px-3 py-2" onClick={()=>void load()}>Refresh metrics</button>{error&&<p role="alert">{error}</p>}{!rows.length&&!busy&&!error&&<p>No reserved requests this month.</p>}
 <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Customer','Reserved','Completed','Failed','Running','Missing session','Credited','Mean completed seconds'].map(h=><th key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.account_id+':'+r.product_code} className="border-t"><td>{accounts.find(a=>a.id===r.account_id)?.legal_company_name||r.account_id}</td><td>{r.reserved}</td><td>{r.completed}</td><td>{r.failed}</td><td>{r.running}</td><td>{r.missing_session}</td><td>{r.credited}</td><td>{r.mean_completed_seconds===null?'—':Number(r.mean_completed_seconds).toFixed(1)}</td></tr>)}</tbody></table></div></section>;
}
