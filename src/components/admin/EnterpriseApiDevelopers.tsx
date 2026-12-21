import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
type Member={user_id:string;email:string;created_at?:string};
const button='rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50';
export default function EnterpriseApiDevelopers({account}:{account:string}){
 const [user,setUser]=useState('');const [members,setMembers]=useState<Member[]>([]);const [candidates,setCandidates]=useState<Member[]>([]);const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);const [revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setMembers([]);setCandidates([]);setUser('');if(account)void Promise.all([supabase.rpc('enterprise_api_admin_developers',{p_account:account}),supabase.rpc('enterprise_api_admin_developer_candidates',{p_account:account})]).then(([m,c])=>{if(active){if(m.error||c.error)setMessage('Unable to load developers.');else{setMembers(m.data||[]);setCandidates(c.data||[]);}}},()=>{if(active)setMessage('Unable to load developers.');});return()=>{active=false;};},[account,revision]);
 async function send(id?:string){
  const {data,error}=await supabase.functions.invoke('platform-invitations',{body:{action:'api_invite',account_id:account,request_id:crypto.randomUUID(),...(id?{user_id:id}:{})}});
  if(error||data?.success!==true||data?.delivery_status!=='submitted')throw new Error('Email submission failed');
 }
 async function invite(id?:string,grant=false){
  if(!account||!window.confirm(grant?'Grant this member API portal access and send an email?':'Send a getting-started email?'))return;
  setBusy(true);setMessage('');let granted=false;
  try{
   if(grant&&id){const {error}=await supabase.rpc('enterprise_api_admin_developer_access',{p_account:account,p_user:id,p_grant:true});if(error)throw error;granted=true;setRevision(n=>n+1);}
   await send(id);
   setMessage('Invitation submitted to email provider. Delivery is not yet confirmed.');
  }catch{setMessage(granted?'Portal access granted, but email was not confirmed. Select Resend to try again.':'Invitation not confirmed. Check active customer access, recipient and email service.');}
  finally{setBusy(false);}
 }
 async function revoke(id:string){
  if(!window.confirm('Remove this member’s API portal access? Their API keys are not revoked.'))return;
  setBusy(true);setMessage('');try{const {error}=await supabase.rpc('enterprise_api_admin_developer_access',{p_account:account,p_user:id,p_grant:false});if(error)throw error;setRevision(n=>n+1);setMessage('Portal access removed.');}catch{setMessage('Unable to remove access.');}finally{setBusy(false);}
 }
 return <section className="border rounded-xl p-4 space-y-4">
  <h3 className="font-semibold">Invite developers</h3>
  <div className="space-y-2"><h4 className="font-medium">Poddle app users</h4><p className="text-sm text-slate-600">Give an existing company member access to Enterprise API inside Poddle.</p><form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();if(user)void invite(user,true);}}><label>Organization member <select className="block border rounded p-2" required disabled={busy||!account} value={user} onChange={e=>setUser(e.target.value)}><option value="">Select member</option>{candidates.filter(c=>!members.some(m=>m.user_id===c.user_id)).map(c=><option key={c.user_id} value={c.user_id}>{c.email||'Organization member'}</option>)}</select></label><button className={button} disabled={busy||!account||!user} type="submit">Grant access &amp; send email</button></form>
  {members.map(m=><div key={m.user_id} className="flex flex-wrap justify-between items-center gap-2 border-t pt-2">{m.email}<div className="flex gap-2"><button className={button} disabled={busy} onClick={()=>void invite(m.user_id)}>Resend email</button><button className={button} disabled={busy} onClick={()=>void revoke(m.user_id)}>Remove access</button></div></div>)}</div>
  <div className="border-t pt-4 space-y-2"><h4 className="font-medium">API-only customer</h4><p className="text-sm text-slate-600">Send setup instructions to the technical contact (or primary contact). No Poddle account is required. Share keys separately and securely.</p><button className={button} disabled={busy||!account} onClick={()=>void invite()}>Send API invitation email</button></div>
  {message&&<p role="status" className="text-sm">{message}</p>}
 </section>;
}
