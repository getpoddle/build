import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
type Failure={account_id:string;product_code:string;request_id:string;completed_at:string;credited_at:string|null};
export default function EnterpriseApiCredits({accounts}:{accounts:{id:string;legal_company_name:string}[]}){
 const [rows,setRows]=useState<Failure[]>([]);
 const [account,setAccount]=useState('');
 const [selected,setSelected]=useState<Failure|null>(null);
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 async function load(){const {data,error}=await supabase.rpc('enterprise_api_admin_failed_sessions');if(error)throw error;setRows((data||[]) as Failure[]);}
 useEffect(()=>{void load().catch(()=>setError('Unable to load failed sessions.'));},[]);
 async function approve(){if(!selected||!reason.trim()||busy)return;setBusy(true);setError('');setNotice('');
 try{const {data,error}=await supabase.rpc('enterprise_api_admin_credit_failed',{p_account:selected.account_id,p_product:selected.product_code,p_request:selected.request_id,p_reason:reason.trim()});if(error)throw error;
 setNotice(data===true?'Quota credit approved.':'No credit applied; request may already be credited or ineligible.');setSelected(null);setReason('');await load();
 }catch{setError('Unable to complete or refresh credit review. Refresh before retrying.');}finally{setBusy(false);}}
 async function recover(){setBusy(true);setError('');setNotice('');try{const {data,error}=await supabase.rpc('enterprise_api_admin_recover_abandoned');if(error)throw error;setNotice(String(data)+' abandoned sessions marked failed. Review credits separately.');await load();}catch{setError('Recovery or refresh failed.');}finally{setBusy(false);}}
 return <section className="space-y-3 border rounded p-4"><h3 className="font-semibold">Failed request review</h3><p className="text-sm">Latest 200 failed sessions. Credits restore monthly allowance, not provider costs or rate-limit counters.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <label className="block">Customer<select className="border rounded p-2 w-full" value={account} onChange={e=>{setAccount(e.target.value);setSelected(null);setReason('');}} disabled={busy}><option value="">All customers</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.legal_company_name}</option>)}</select></label>
 <button disabled={busy} className="border rounded px-3 py-2" onClick={()=>void load().catch(()=>setError('Refresh failed.'))}>Refresh failures</button> <button disabled={busy} className="border rounded px-3 py-2" onClick={()=>{if(window.confirm("Mark running sessions older than 30 minutes as failed?"))void recover();}}>Recover abandoned sessions</button>
 {rows.filter(r=>!account||r.account_id===account).map(r=><div key={[r.account_id,r.product_code,r.request_id].join(':')} className="border-t py-2 break-all"><p>{accounts.find(a=>a.id===r.account_id)?.legal_company_name||r.account_id} · {r.product_code}</p><p>{r.request_id} · {r.completed_at}</p>{r.credited_at?<p>Credited {r.credited_at}</p>:<button disabled={busy} className="border rounded px-3 py-2" onClick={()=>{setSelected(r);setReason('');}}>Review credit</button>}</div>)}
 {selected&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();if(window.confirm('Restore one monthly request credit?'))void approve();}}><p>Selected request: {selected.request_id}</p><label className="block">Reason<textarea required maxLength={500} className="border rounded p-2 w-full" value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label><button disabled={busy||!reason.trim()} className="border rounded px-3 py-2" type="submit">Approve credit</button> <button type="button" disabled={busy} onClick={()=>{setSelected(null);setReason('');}}>Cancel</button></form>}
 </section>;
}
