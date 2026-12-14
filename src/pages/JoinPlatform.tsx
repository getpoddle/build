import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';

export default function JoinPlatform({token,onNavigate}:{token:string;onNavigate:(page:string)=>void}) {
 const {user}=useAuth();
 const [name,setName]=useState('');
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [accepted,setAccepted]=useState(false);
 const enabled=import.meta.env.VITE_PLATFORM_INVITATIONS_ENABLED==='true';
 async function accept(){
  if(!enabled||!user||busy||!name.trim()||name.trim().length>120)return;
  setBusy(true);setMessage('');
  try{
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
   const {data,error}=await supabase.rpc('accept_platform_invitation',{p_token_hash:hash,p_company_name:name.trim()});
   if(error||!data?.organization_id)throw new Error('Acceptance failed');
   sessionStorage.removeItem('pendingPlatformInviteToken');
   sessionStorage.removeItem('postLoginRedirect');
   setAccepted(true);
  }catch{setMessage('Unable to accept invitation. Check that you verified the invited email address and that the link is still valid.');}
  finally{setBusy(false);}
 }
 return <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50"><section className="w-full max-w-md bg-white border rounded-xl p-8 space-y-4">
 <h1 className="text-xl font-bold">Welcome to Poddle</h1>
 {!enabled?<p>Invitation onboarding is not available yet.</p>:accepted?<><p>Your company has been created. Your licence may require administrator activation.</p><button className="btn-primary px-4 py-2" onClick={()=>onNavigate('organization')}>Go to organization</button></>:!user?<><p>Register or sign in with the email address that received this invitation.</p><button className="btn-primary px-4 py-2" onClick={()=>{sessionStorage.setItem('pendingPlatformInviteToken',token);sessionStorage.setItem('postLoginRedirect','#join-platform/'+token);onNavigate('auth');}}>Register or sign in</button></>:<form className="space-y-4" onSubmit={e=>{e.preventDefault();void accept();}}><p>Signed in as {user.email}. Name your company to complete onboarding.</p><label className="block">Company name<input required maxLength={120} className="block border rounded p-2 w-full" value={name} onChange={e=>setName(e.target.value)}/></label><button className="btn-primary px-4 py-2" disabled={busy||!name.trim()}>{busy?'Creating company…':'Create company'}</button></form>}
 {message&&<p role="alert">{message}</p>}
 </section></main>;
}
