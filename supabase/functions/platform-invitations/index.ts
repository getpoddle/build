import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const headers = {"Access-Control-Allow-Origin":"https://poddleme.com","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const reply = (status:number, body:unknown) => new Response(JSON.stringify(body),{status,headers});
Deno.serve(async req => {
 if(req.method==="OPTIONS") return new Response(null,{headers});
 if(req.method!=="POST") return reply(405,{error:"Method not allowed"});
 try {
 const authorization=req.headers.get("Authorization");
 if(!authorization) return reply(401,{error:"Unauthorized"});
 const url=Deno.env.get("SUPABASE_URL")!;
 const client=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:authorization}}});
 const {data:{user},error:authError}=await client.auth.getUser();
 if(authError||!user) return reply(401,{error:"Unauthorized"});
 const {data:admin,error:adminError}=await client.rpc("is_admin");
 if(adminError||admin!==true) return reply(403,{error:"Forbidden"});
 const service=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
 const body=await req.json();
 if(body.action==="list"){
 const {data,error}=await service.from("platform_invitations").select("id,invited_email,access_type,created_at,expires_at,revoked_at,accepted_at,organization_id,delivery_status").order("created_at",{ascending:false}).limit(200);
 return error?reply(503,{error:"Invitations unavailable"}):reply(200,{invitations:data});
 }
 if(body.action==="revoke"){
 if(typeof body.id!=="string"||!/^[0-9a-f-]{36}$/i.test(body.id)) return reply(400,{error:"Invalid invitation"});
 const {data,error}=await service.from("platform_invitations").update({revoked_at:new Date().toISOString()}).eq("id",body.id).is("accepted_at",null).is("revoked_at",null).select("id").maybeSingle();
 return error||!data?reply(409,{error:"Invitation cannot be revoked"}):reply(200,{success:true});
 }
 // Sending remains disabled until registration and atomic provisioning pass the release gate.
 if(body.action==="send"||body.action==="resend"){
 if(Deno.env.get("PLATFORM_INVITATIONS_ENABLED")!=="true") return reply(503,{error:"Platform invitation onboarding is not enabled yet"});
 const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
 if(body.action==="send"&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!["complimentary","demonstration"].includes(body.access_type))) return reply(400,{error:"Invalid recipient or access type"});
 if(body.action==="send"&&typeof body.enable_war_room!=="boolean") return reply(400,{error:"Explicit capability selection required"});
 const limits=[body.licence_days,body.authorized_users,body.max_workspaces,body.max_departments,body.ai_session_limit];
 const maxima=[365,10000,10000,10000,1000000];
 if(body.action==="send"&&limits.some((n,j)=>!Number.isInteger(n)||n<1||n>maxima[j])) return reply(400,{error:"Explicit licence limits required"});
 const key=Deno.env.get("RESEND_API_KEY");
 if(!key) return reply(503,{error:"Email service unavailable"});
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
 let inv:string; let recipient=email;
 if(body.action==="resend"){
 if(typeof body.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)) return reply(400,{error:"Invalid invitation"});
 const {data,error}=await service.rpc("rotate_platform_invitation",{p_id:body.id,p_token_hash:hash,p_admin_id:user.id});
 if(error||typeof data!=="string") return reply(409,{error:"Unable to resend invitation"});
 inv=body.id; recipient=data;
 }else{
  const {data:created,error}=await service.rpc("create_platform_invitation",{p_email:email,p_token_hash:hash,p_access_type:body.access_type,p_admin_id:user.id,p_days:limits[0],p_users:limits[1],p_workspaces:limits[2],p_departments:limits[3],p_sessions:limits[4],p_war_room:body.enable_war_room});
 if(error||!created) return reply(409,{error:"Unable to create invitation"});

 inv=created;
 }
 let submitted=false;
 try {
 const res=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"platform-invite/"+inv+"/"+hash},body:JSON.stringify({from:"Poddle <hello@poddleme.com>",to:[recipient],subject:"You're invited to join Poddle",html:'<h1>Welcome to Poddle</h1><p>You have been invited to register and set up your company on Poddle.</p><p><a href="https://poddleme.com/#join-platform/'+token+'">Accept invitation</a></p><p>Use this link before the invitation expires. If unexpected, ignore this email.</p>'})});
 submitted=res.ok;
 }catch{/* record failed submission */}
 const {data:saved,error:saveError}=await service.from("platform_invitations").update({delivery_status:submitted?"submitted":"failed"}).eq("id",inv).eq("token_hash",hash).is("revoked_at",null).is("accepted_at",null).select("id").maybeSingle();
 if(saveError||!saved) return reply(503,{error:"Email submission status could not be recorded"});
 return submitted?reply(200,{success:true,delivery_status:"submitted"}):reply(502,{error:"Email submission failed"});
 }
 return reply(400,{error:"Unknown action"});
 }catch{return reply(500,{error:"Invitation request failed"});}
});
