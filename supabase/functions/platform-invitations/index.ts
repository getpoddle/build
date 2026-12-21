import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const baseHeaders = {"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const validId=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validEmail=(x:unknown):x is string=>typeof x==="string"&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
Deno.serve(async req => {
 const origin=req.headers.get("origin");
 const allowed=["https://poddleme.com","https://www.poddleme.com"];
 const headers={...baseHeaders,"Cache-Control":"no-store","Vary":"Origin",...(origin&&allowed.includes(origin)?{"Access-Control-Allow-Origin":origin}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!allowed.includes(origin))return reply(403,{error:"Forbidden"});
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
 return error?reply(503,{error:"Invitations unavailable"}):reply(200,{invitations:data,send_ready:Deno.env.get("PLATFORM_INVITATIONS_ENABLED")==="true"&&!!Deno.env.get("RESEND_API_KEY"),email_ready:!!Deno.env.get("RESEND_API_KEY")});
 }
 if(body.action==="api_invite"){
 const key=Deno.env.get("RESEND_API_KEY");
 if(!key)return reply(503,{error:"Email service unavailable"});
 if(!validId(body.account_id)||!validId(body.request_id)||(body.user_id!==undefined&&!validId(body.user_id)))return reply(400,{error:"Invalid customer or recipient"});
 const accountId=body.account_id;
 const {data:customer,error:accountError}=await service.from("enterprise_accounts").select("id,status,organization_id,technical_contact_email,primary_contact_email").eq("id",accountId).eq("status","active").maybeSingle();
 if(accountError||!customer)return reply(409,{error:"Customer access is not active"});
 const today=new Date().toISOString().slice(0,10), now=new Date().toISOString();
 const [contracts,licences,entitlements,products]=await Promise.all([
  service.from("enterprise_contracts").select("id").eq("account_id",accountId).eq("status","active").lte("start_date",today).gte("end_date",today),
  service.from("enterprise_licences").select("contract_id,organization_id").eq("account_id",accountId).eq("status","active").lte("access_start",today).gte("access_end",today),
  service.from("enterprise_api_entitlements").select("contract_id,product_code").eq("account_id",accountId).eq("enabled",true).lte("valid_from",now).gt("valid_until",now),
  service.from("enterprise_api_products").select("code").eq("enabled",true).eq("runtime_ready",true)
 ]);
 if(contracts.error||licences.error||entitlements.error||products.error)return reply(503,{error:"Unable to check customer access"});
 const contractIds=new Set(contracts.data.map(x=>x.id));
 const licenceIds=new Set(licences.data.filter(x=>x.organization_id&&x.organization_id===customer.organization_id).map(x=>x.contract_id));
 const publicCodes=new Set(["decision_ledger","decision_trail","decision_map","decision_replay","decision_ownership","delegation_of_authority","decision_assurance","decision_exposure","evidence_identification","evidence_verification","outcome_intelligence","pattern_intelligence","governance_report","war_room","quick_analysis"]);
 const ready=new Set(products.data.map(x=>x.code));
 if(!entitlements.data.some(x=>contractIds.has(x.contract_id)&&licenceIds.has(x.contract_id)&&publicCodes.has(x.product_code)&&ready.has(x.product_code)))return reply(409,{error:"Customer has no active API features"});
 let recipient=customer.technical_contact_email||customer.primary_contact_email;
 if(body.user_id!==undefined){
  const [members,candidates]=await Promise.all([client.rpc("enterprise_api_admin_developers",{p_account:accountId}),client.rpc("enterprise_api_admin_developer_candidates",{p_account:accountId})]);
  if(members.error||candidates.error||!Array.isArray(members.data)||!Array.isArray(candidates.data))return reply(503,{error:"Unable to check developer access"});
  if(!members.data.some((x:{user_id:string})=>x.user_id===body.user_id))return reply(409,{error:"Grant developer access first"});
  recipient=candidates.data.find((x:{user_id:string})=>x.user_id===body.user_id)?.email;
 }
 if(!validEmail(recipient))return reply(409,{error:"No valid recipient configured"});
 const href=body.user_id?"https://poddleme.com/#enterprise-api":"https://api.poddleme.com/developers/";
 const idempotency="enterprise-api-invite/"+accountId+"/"+(body.user_id||"contact")+"/"+body.request_id;
 let submitted=false;
 try{
  const res=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":idempotency},body:JSON.stringify({from:"Poddle <hello@poddleme.com>",to:[recipient],subject:"Get started with the Poddle Enterprise API",html:'<h1>Welcome to the Poddle Enterprise API</h1><p>Your organization has access to Enterprise API features. Open the guide to get started. Your administrator will provide your API key securely; it is never sent by email.</p><p><a href="'+href+'">Open Enterprise API</a></p>'})});
  submitted=res.ok;
 }catch{/* report provider failure without logging credentials */}
 const {error:auditError}=await service.from("enterprise_api_audit_logs").insert({account_id:accountId,actor_id:user.id,action:submitted?"api_invitation_submitted":"api_invitation_failed"});
 if(auditError)return reply(503,{error:"Email submission status could not be recorded"});
 return submitted?reply(200,{success:true,delivery_status:"submitted"}):reply(502,{error:"Email submission failed"});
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
