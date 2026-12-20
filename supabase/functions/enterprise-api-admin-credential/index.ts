import { createClient } from "npm:@supabase/supabase-js@2";
import {parseAgentGrant,agentScopes} from "../_shared/enterprise-agent-contract.ts";
import {actionVerificationEnabled,parseActionVerifier,importActionSourceKey} from "../_shared/enterprise-action-verification-contract.ts";
import { generateEnterpriseApiCredential } from "../_shared/enterprise-api-credential.ts";
Deno.serve(async (req) => {
 const origin=req.headers.get("origin");
 const allowed=(Deno.env.get("ENTERPRISE_API_ADMIN_ORIGINS")||"https://poddleme.com,https://www.poddleme.com").split(",").map(x=>x.trim());
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",...(origin&&allowed.includes(origin)?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!allowed.includes(origin))return reply(403,{error:"Forbidden"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
 try {
 const authorization=req.headers.get("authorization");
 if(!authorization?.startsWith("Bearer "))return reply(401,{error:"Unauthorized"});
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
 const {data:{user},error:authError}=await client.auth.getUser();
 if(authError||!user)return reply(401,{error:"Unauthorized"});
 const body=await req.json();
 if(typeof body.account_id!=="string"||!Array.isArray(body.products)||body.products.length<1||body.products.length>100||body.products.some((p:unknown)=>typeof p!=="string")||typeof body.expires_at!=="string")return reply(400,{error:"Invalid input"});
 const agent=body.agent===undefined?null:parseAgentGrant(body.agent);
 const reviewer=body.reviewer;
 const verifier=body.action_verifier===undefined?null:parseActionVerifier(body.action_verifier);
 if(verifier){
  if(body.agent!==undefined||body.reviewer!==undefined||body.rotate_key_id!=null||!actionVerificationEnabled(k=>Deno.env.get(k))||body.products.length!==1||body.products[0]!=="evidence_verification")return reply(400,{error:"Invalid or unavailable action verifier"});
  await importActionSourceKey(verifier.public_key_hex);
 }
 if(reviewer!==undefined){
  if(body.agent!==undefined||body.rotate_key_id!=null||Deno.env.get("ENTERPRISE_EVIDENCE_REVIEWS_ENABLED")!=="true"||body.products.length!==1||body.products[0]!=="evidence_verification"||!reviewer||typeof reviewer!=="object"||Array.isArray(reviewer)||Object.keys(reviewer).some(k=>!["name","authority_reference"].includes(k))||typeof reviewer.name!=="string"||reviewer.name.trim().length<1||reviewer.name.trim().length>100||typeof reviewer.authority_reference!=="string"||reviewer.authority_reference.trim().length<1||reviewer.authority_reference.trim().length>500)return reply(400,{error:"Invalid or unavailable reviewer credential"});
 }
 if(agent&&(Deno.env.get("ENTERPRISE_AGENT_GOVERNANCE_ENABLED")!=="true"||!agentScopes.every(p=>body.products.includes(p))))return reply(400,{error:"Agent governance unavailable or required scopes missing"});
 const {raw,digest}=await generateEnterpriseApiCredential();
 const {data,error}=verifier?await client.rpc("enterprise_api_issue_action_verifier",{p_account:body.account_id,p_digest:digest,p_expires:body.expires_at,p_name:verifier.name,p_reference:verifier.authority_reference,p_public_key:verifier.public_key_hex}):reviewer?await client.rpc("enterprise_api_issue_evidence_reviewer",{p_account:body.account_id,p_digest:digest,p_expires:body.expires_at,p_name:reviewer.name,p_reference:reviewer.authority_reference}):agent?await client.rpc("enterprise_api_issue_agent_key",{p_account:body.account_id,p_digest:digest,p_expires:body.expires_at,p_products:body.products,p_rotate:body.rotate_key_id??null,p_agent:agent}):await client.rpc("enterprise_api_issue_key",{p_account:body.account_id,p_digest:digest,p_expires:body.expires_at,p_products:body.products,p_rotate:body.rotate_key_id??null});
 if(error)return reply(error.code==="42501"?403:400,{error:"Credential issuance rejected"});
 return reply(201,verifier?{id:data.id,verifier_id:data.verifier_id,mode:data.mode,credential:raw}:reviewer?{id:data.id,reviewer_id:data.reviewer_id,mode:data.mode,credential:raw}:agent?{id:data.id,agent_id:data.agent_id,mode:data.mode,credential:raw}:{id:data,credential:raw});
 }catch{return reply(400,{error:"Request failed"});}
});
