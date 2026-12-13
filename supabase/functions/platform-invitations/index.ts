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
 if(body.action==="send"||body.action==="resend") return reply(503,{error:"Platform invitation onboarding is not enabled yet"});
 return reply(400,{error:"Unknown action"});
 }catch{return reply(500,{error:"Invitation request failed"});}
});
