import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface Invitation {
 id: string; invited_email: string; access_type: string; created_at: string;
 expires_at: string; revoked_at: string | null; accepted_at: string | null;
 delivery_status: string;
}

export default function PlatformInvitations() {
 const [email,setEmail]=useState('');
 const [access,setAccess]=useState('demonstration');
 const [warRoom,setWarRoom]=useState(false);
 const [limits,setLimits]=useState({licence_days:30,authorized_users:1,max_workspaces:5,max_departments:1,ai_session_limit:20});
 const [rows,setRows]=useState<Invitation[]>([]);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [sendReady,setSendReady]=useState(false);
 const [checked,setChecked]=useState(false);
 async function request(action:string,id?:string) {
  setBusy(true); setMessage('');
  try {
   const {data,error}=await supabase.functions.invoke('platform-invitations',{body:{action,id,email:email.trim(),access_type:access,enable_war_room:warRoom,...limits}});
   if(error||data?.error) throw new Error('Request failed');
   if(action==='list') {
    if(!Array.isArray(data?.invitations)) throw new Error('Invalid response');
    setRows(data.invitations);
    setSendReady(data.send_ready===true);setChecked(true);
   } else if(action==='send'||action==='resend') {
    if(data?.success!==true||data?.delivery_status!=='submitted') throw new Error('Submission not confirmed');
    if(action==='send') setEmail('');
    setMessage('Invitation submitted to email provider. Delivery is not yet confirmed.');
    const refreshed=await supabase.functions.invoke('platform-invitations',{body:{action:'list'}});
    if(!refreshed.error&&Array.isArray(refreshed.data?.invitations)) setRows(refreshed.data.invitations);
   } else {
    if(data?.success!==true) throw new Error('Revocation not confirmed');
    setRows(old=>old.map(row=>row.id===id?{...row,revoked_at:new Date().toISOString()}:row));
    setMessage('Invitation revoked. Refresh to confirm current status.');
   }
  } catch {if(action==='list'){setSendReady(false);setChecked(true);}setMessage('Invitation request not confirmed. Check the email service and refresh before retrying.');}
  finally {setBusy(false);}
 }
 useEffect(()=>{void request('list');},[]);
 return <section className="border border-slate-200 rounded-xl p-4 mb-5 space-y-3">
  <h4 className="font-bold text-slate-900">Invite someone to Poddle</h4>
  <p className="text-sm text-slate-600">Recipients register with their invited email and create their own company. No existing organization is required.</p>
  <label className="block text-sm font-medium">Recipient email
   <input type="email" value={email} onChange={e=>setEmail(e.target.value)} className="block w-full border rounded p-2" placeholder="name@company.com"/>
  </label>
  <label className="block text-sm font-medium">Access type
   <select value={access} onChange={e=>setAccess(e.target.value)} className="block w-full border rounded p-2">
    <option value="demonstration">Demonstration</option><option value="complimentary">Complimentary</option>
   </select>
  </label>
  <label className="block text-sm"><input type="checkbox" checked={warRoom} onChange={e=>setWarRoom(e.target.checked)}/> War Room and Synthesis</label>
  <details><summary className="cursor-pointer text-sm font-medium">Access limits</summary>{Object.entries(limits).map(([key,value])=><label key={key} className="block text-sm font-medium">{key.replace(/_/g,' ')}<input type="number" min={1} value={value} onChange={e=>setLimits(old=>({...old,[key]:Number(e.target.value)}))} className="block w-full border rounded p-2"/></label>)}</details>
  <button type="button" disabled={busy||!email.trim()||!sendReady} onClick={()=>void request('send')} className="rounded bg-blue-700 text-white px-4 py-2 disabled:opacity-50">Send invitation email</button>
  <p className="text-xs text-slate-500">{!checked?'Checking email availability…':sendReady?'Email service configured. Delivery is confirmed separately.':'Invitation sending is not enabled on the server. Contact support.'}</p>
  <button type="button" disabled={busy} onClick={()=>void request('list')} className="text-sm text-blue-700">Refresh platform invitations</button>
  {message && <p role="status" className="text-sm">{message}</p>}
  <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr><th>Recipient</th><th>Access</th><th>Status</th><th>Email</th><th>Expires</th><th>Actions</th></tr></thead><tbody>
   {rows.map(row=><tr key={row.id} className="border-t"><td>{row.invited_email}</td><td>{row.access_type}</td><td>{row.accepted_at?'Accepted':row.revoked_at?'Revoked':Date.parse(row.expires_at)<=Date.now()?'Expired':'Pending'}</td><td>{row.delivery_status==='submitted'?'Submitted to provider':row.delivery_status}</td><td>{new Date(row.expires_at).toLocaleString()}</td><td>{!row.accepted_at&&!row.revoked_at&&Date.parse(row.expires_at)>Date.now()&&<button type="button" disabled={busy||!sendReady} onClick={()=>{if(window.confirm('Resend invitation? The previous link will stop working.')) void request('resend',row.id);}} className="text-blue-700 mr-3">Resend</button>}{!row.accepted_at&&!row.revoked_at&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm('Revoke this invitation?')) void request('revoke',row.id);}} className="text-red-700">Revoke</button>}</td></tr>)}
  </tbody></table></div>
 </section>;
}
