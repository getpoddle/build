import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const headers={"Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async(req)=>{
 if(req.method!=="GET")return reply(405,{error:"method_not_allowed"});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized"});
 const url=new URL(req.url);const product=url.searchParams.get("product");const session=url.searchParams.get("session_id");
 if(!session||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session)||!product||product!=="war_room")return reply(400,{error:"invalid_input"});
 if(Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")!=="true")return reply(503,{error:"unavailable"});
 try{
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 const digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const {data,error}=await client.rpc("enterprise_api_read_session",{p_digest:digest,p_product:product,p_session:session});
 if(error)return reply(503,{error:"unavailable"});
 if(!data)return reply(404,{error:"session_not_found"});
 if(data.workflow==="governance"&&(Deno.env.get("ENTERPRISE_DECISION_GOVERNANCE_WORKFLOW_ENABLED")!=="true"||!["DECISION_ASSURANCE","DELEGATION_OF_AUTHORITY","EVIDENCE_IDENTIFICATION"].every(p=>runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+p+"_API_ENABLED")))))return reply(503,{error:"governance_workflow_unavailable"});
 return reply(200,data);
 }catch{return reply(503,{error:"unavailable"});}
});
