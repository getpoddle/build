import { useEffect,useState } from 'react';
import { supabase } from '../../lib/supabase';
type Row={account_id:string;product_code:string;provider:string;model:string;recorded_calls:number;unpriced_calls:number;estimated_usd:number|null};
export default function EnterpriseApiCosts({accounts}:{accounts:{id:string;legal_company_name:string}[]}){
 const [rows,setRows]=useState<Row[]>([]);
 const [provider,setProvider]=useState('anthropic');
 const [model,setModel]=useState('');
 const [from,setFrom]=useState('');
 const [input,setInput]=useState('');
 const [output,setOutput]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [account,setAccount]=useState('');
 async function load(){const {data,error}=await supabase.rpc('enterprise_api_admin_cost_summary');if(error)throw error;setRows((data||[]) as Row[]);}
 useEffect(()=>{void load().catch(()=>setError('Unable to load cost estimates.'));},[]);
 async function save(){setBusy(true);setError('');setNotice('');try{
 const i=Number(input),o=Number(output);if(!input.trim()||!output.trim()||!Number.isFinite(i)||!Number.isFinite(o)||i<0||o<0||i>100000||o>100000||!model.trim()||!from)throw Error();
 const {error}=await supabase.rpc('enterprise_api_admin_set_provider_price',{p_provider:provider,p_model:model.trim(),p_from:new Date(from).toISOString(),p_input:i,p_output:o});if(error)throw error;
 setNotice('Price recorded.');await load();
 }catch{setError('Unable to save price or refresh estimates. Check effective date and model.');}finally{setBusy(false);}}
 const visible=rows.filter(r=>!account||r.account_id===account);
 const total=visible.reduce((sum,r)=>sum+Number(r.estimated_usd||0),0);
 const missing=visible.reduce((sum,r)=>sum+Number(r.unpriced_calls),0);
 const field='rounded border border-slate-300 p-2 w-full';
 return <section className="space-y-3 border rounded p-4">
 <h3 className="font-semibold">AI provider costs</h3><p className="text-sm">Current UTC month. Estimates exclude unrecorded calls and other provider charges.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <form className="space-y-2" onSubmit={e=>{e.preventDefault();void save();}}><fieldset disabled={busy} className="space-y-2">
 <label className="block">Provider<select className={field} value={provider} onChange={e=>setProvider(e.target.value)}><option value="anthropic">Anthropic</option><option value="openai">OpenAI</option></select></label>
 <label className="block">Exact model identifier<input required maxLength={120} className={field} value={model} onChange={e=>setModel(e.target.value)}/></label>
 <label className="block">Effective from (local time)<input required type="datetime-local" className={field} value={from} onChange={e=>setFrom(e.target.value)}/></label>
 <label className="block">Input USD per million tokens<input required type="number" min="0" max="100000" step="any" className={field} value={input} onChange={e=>setInput(e.target.value)}/></label>
 <label className="block">Output USD per million tokens<input required type="number" min="0" max="100000" step="any" className={field} value={output} onChange={e=>setOutput(e.target.value)}/></label>
 <button className="rounded border px-3 py-2" type="submit">Add effective price</button></fieldset></form>
 <label className="block">Customer filter<select className={field} value={account} onChange={e=>setAccount(e.target.value)}><option value="">All customers</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.legal_company_name}</option>)}</select></label>
 <p>Recorded estimated cost: ${total.toFixed(4)} USD · {missing} unpriced calls</p>
 {!visible.length&&<p>No recorded consumption in this period.</p>}
 <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Customer','Product','Provider / model','Calls','Unpriced','Estimated USD'].map(h=><th key={h} className="text-left p-2">{h}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={[r.account_id,r.product_code,r.provider,r.model].join(':')} className="border-t"><td>{accounts.find(a=>a.id===r.account_id)?.legal_company_name||r.account_id}</td><td>{r.product_code}</td><td>{r.provider} / {r.model}</td><td>{r.recorded_calls}</td><td>{r.unpriced_calls}</td><td>{r.estimated_usd===null?'Unknown':Number(r.estimated_usd).toFixed(4)}</td></tr>)}</tbody></table></div>
 </section>;
}
