import {createClient} from "npm:@supabase/supabase-js@2";
import {DECISION_ID} from "../_shared/enterprise-decision-contract.ts";
import {agentScopes} from "../_shared/enterprise-agent-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import {actionVerificationEnabled,parseActionObservation,verifyActionObservation} from "../_shared/enterprise-action-verification-contract.ts";
const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify({...body,execution_allowed:false}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized"});
 if(!actionVerificationEnabled(k=>Deno.env.get(k))||![...agentScopes,"evidence_verification"].every(p=>runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+p.toUpperCase()+"_API_ENABLED"))))return reply(503,{error:"unavailable"});
 const requestId=req.headers.get("idempotency-key")?.toLowerCase();
 if(!requestId||!DECISION_ID.test(requestId)||new URL(req.url).searchParams.size!==0)return reply(400,{error:"invalid_input"});
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
 try{
  const reader=req.body?.getReader();if(!reader)return reply(400,{error:"invalid_input"});
  const decoder=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return reply(400,{error:"invalid_input"});}
  let parsed;try{parsed=parseActionObservation(JSON.parse(raw));}catch{return reply(400,{error:"invalid_input"});}
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const identity=await client.rpc("enterprise_api_action_verifier_identity",{p_digest:digest});
  if(identity.error)return reply(503,{error:"unavailable"});
  const ident=identity.data;
  if(!ident||typeof ident.verifier_id!=="string"||typeof ident.public_key_hex!=="string")return reply(404,{error:"verification_not_found"});
  if(!await verifyActionObservation(ident.public_key_hex,ident.verifier_id,requestId,parsed.input,parsed.signature_hex))return reply(403,{error:"invalid_signature"});
  const result=await client.rpc("enterprise_api_record_action_observation",{p_digest:digest,p_request:requestId,p_verified_verifier:ident.verifier_id,p_verified_key:ident.public_key_hex,p_input:parsed.input,p_signature:parsed.signature_hex});
  if(result.error)return reply(503,{error:"unavailable"});
  const data=result.data;
  if(!data||data.status==="unauthorized")return reply(404,{error:"verification_not_found"});
  if(data.status==="invalid_input")return reply(400,{error:"invalid_input"});
  if(["duplicate","stale","observation_expired"].includes(data.status))return reply(409,{error:data.status});
  if(["quota_exceeded","rate_limited"].includes(data.status))return reply(429,{error:data.status});
  if(data.status==="recorded"&&data.execution_allowed===false&&data.approval_status==="not_granted"&&["matched","mismatch"].includes(data.verdict))return reply(201,data);
  return reply(503,{error:"unavailable"});
 }catch{return reply(503,{error:"unavailable"});}
});
