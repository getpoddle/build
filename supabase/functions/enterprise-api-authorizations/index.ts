import {createClient} from "npm:@supabase/supabase-js@2";
import {DECISION_ID} from "../_shared/enterprise-decision-contract.ts";
import {agentScopes,parseAgentAction} from "../_shared/enterprise-agent-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import {actionVerificationEnabled} from "../_shared/enterprise-action-verification-contract.ts";
import {executionPermitsEnabled} from "../_shared/enterprise-execution-permit-contract.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method!=="GET"&&req.method!=="POST")return reply(405,{error:"method_not_allowed",execution_allowed:false});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized",execution_allowed:false});
 if(Deno.env.get("ENTERPRISE_AGENT_GOVERNANCE_ENABLED")!=="true"||!agentScopes.every(p=>runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+p.toUpperCase()+"_API_ENABLED"))))return reply(503,{error:"unavailable",execution_allowed:false});
 try{
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const params=new URL(req.url).searchParams;
  const policyView=params.has("view");
  if(policyView&&params.get("view")!=="policy")return reply(400,{error:"invalid_input",execution_allowed:false});
  if(policyView&&(Deno.env.get("ENTERPRISE_AGENT_POLICY_BINDING_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_EVIDENCE_REVIEWS_ENABLED")!=="true"||!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_EVIDENCE_VERIFICATION_API_ENABLED"))))return reply(503,{error:"unavailable",execution_allowed:false});
  let result;
  if(req.method==="GET"){
   const id=params.get("request_id");
   if(!id||!DECISION_ID.test(id)||[...params.keys()].length!==(policyView?2:1))return reply(400,{error:"invalid_input",execution_allowed:false});
   const humanReview=policyView&&Deno.env.get("ENTERPRISE_AGENT_HUMAN_REVIEW_ENABLED")==="true";
   const observation=policyView&&actionVerificationEnabled(k=>Deno.env.get(k));
   const runtime=policyView&&executionPermitsEnabled(k=>Deno.env.get(k));
   result=runtime?await client.rpc("enterprise_api_read_bound_action_with_permit",{p_digest:digest,p_request:id}):observation?await client.rpc("enterprise_api_read_bound_action_with_observation",{p_digest:digest,p_request:id,p_include_human_review:humanReview}):await client.rpc(humanReview?"enterprise_api_read_bound_action_with_human_review":policyView?"enterprise_api_read_bound_action":"enterprise_api_read_action_request",{p_digest:digest,p_request:id});
  }else{
   const id=req.headers.get("idempotency-key");
   if(!id||!DECISION_ID.test(id)||[...params.keys()].length!==(policyView?1:0))return reply(400,{error:"invalid_input",execution_allowed:false});
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type",execution_allowed:false});
   const reader=req.body?.getReader();if(!reader)return reply(400,{error:"invalid_input",execution_allowed:false});
   const decoder=new TextDecoder();let raw="",size=0;
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply(413,{error:"payload_too_large",execution_allowed:false});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
   let input;try{input=parseAgentAction(JSON.parse(raw));}catch{return reply(400,{error:"invalid_input",execution_allowed:false});}
   result=await client.rpc(policyView?"enterprise_api_request_bound_action":"enterprise_api_request_action",{p_digest:digest,p_request:id,p_decision:input.decision_id,p_action:input.action});
  }
  if(result.error)return reply(503,{error:"unavailable",execution_allowed:false});
  const data=result.data;
  if(!data||data.status==="unauthorized")return reply(404,{error:"authorization_not_found",execution_allowed:false});
  if(data.status==="invalid_input")return reply(400,{error:"invalid_input",execution_allowed:false});
  if(data.status==="duplicate")return reply(409,{error:"duplicate",execution_allowed:false});
  if(data.status==="rate_limited"||data.status==="quota_exceeded")return reply(429,{error:data.status,execution_allowed:false});
  if((data.status==="denied"||data.status==="review_required")&&data.execution_allowed===false){
   if(policyView&&(!data.policy_binding||data.policy_binding.execution_allowed!==false||typeof data.matches_current_inputs!=="boolean"))return reply(503,{error:"unavailable",execution_allowed:false});
   if(policyView&&req.method==="GET"&&Deno.env.get("ENTERPRISE_AGENT_HUMAN_REVIEW_ENABLED")==="true"&&(!data.human_review||data.human_review.execution_allowed!==false||data.human_review.approval_status!=="not_granted"))return reply(503,{error:"unavailable",execution_allowed:false});
   if(policyView&&req.method==="GET"&&actionVerificationEnabled(k=>Deno.env.get(k))&&(!data.action_verification||data.action_verification.execution_allowed!==false||data.action_verification.approval_status!=="not_granted"))return reply(503,{error:"unavailable",execution_allowed:false});
   if(policyView&&req.method==="GET"&&executionPermitsEnabled(k=>Deno.env.get(k))&&(!data.execution_permit||data.execution_permit.execution_allowed!==false))return reply(503,{error:"unavailable",execution_allowed:false});
   return reply(req.method==="POST"?201:200,data);
  }
  return reply(503,{error:"unavailable",execution_allowed:false});
 }catch{return reply(503,{error:"unavailable",execution_allowed:false});}
});
