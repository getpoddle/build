import {createClient} from "npm:@supabase/supabase-js@2";
import {DECISION_ID} from "../_shared/enterprise-decision-contract.ts";
import {agentScopes} from "../_shared/enterprise-agent-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import {executionPermitsEnabled,generatePermitToken,hashPermitToken,isPositiveConsumeReceipt,parseExecutionPermit} from "../_shared/enterprise-execution-permit-contract.ts";
const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const deny=(status:number,error:string)=>reply(status,{error,execution_allowed:false});
Deno.serve(async req=>{
 if(req.method!=="POST")return deny(405,"method_not_allowed");
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return deny(401,"unauthorized");
 const requestId=req.headers.get("idempotency-key")?.toLowerCase();
 if(!requestId||!DECISION_ID.test(requestId)||new URL(req.url).searchParams.size!==0)return deny(400,"invalid_input");
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return deny(415,"unsupported_media_type");
 try{
  const reader=req.body?.getReader();if(!reader)return deny(400,"invalid_input");
  const decoder=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return deny(413,"payload_too_large");}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return deny(400,"invalid_input");}
  let input;try{input=parseExecutionPermit(JSON.parse(raw));}catch{return deny(400,"invalid_input");}
  // A disabled runtime cannot issue or consume; authenticated revocation can
  // still be attempted if the candidate is installed, even after shutdown.
  if(input.operation!=="revoke"&&(!executionPermitsEnabled(k=>Deno.env.get(k))||![...agentScopes,"evidence_verification"].every(p=>runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+p.toUpperCase()+"_API_ENABLED")))))return deny(503,"execution_unavailable");
  const digest=await hashPermitToken(token);
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const generated=input.operation==="issue"?await generatePermitToken():null;
  const result=input.operation==="issue"?await client.rpc("enterprise_api_issue_execution_permit",{p_digest:digest,p_request:requestId,p_authorization:input.authorization_id,p_binding_digest:input.binding_digest,p_permit_digest:generated!.digest})
   :input.operation==="consume"?await client.rpc("enterprise_api_consume_execution_permit",{p_digest:digest,p_request:requestId,p_permit:input.permit_id,p_permit_digest:await hashPermitToken(input.permit_token),p_binding_digest:input.binding_digest,p_action:input.action})
   :await client.rpc("enterprise_api_revoke_execution_permit",{p_digest:digest,p_request:requestId,p_permit:input.permit_id});
  if(result.error)return deny(503,"execution_unavailable");
  const data=result.data;
  if(!data||data.status==="unauthorized")return deny(404,"permit_not_found");
  if(data.status==="invalid_input")return deny(400,"invalid_input");
  if(["duplicate","terminal","stale","blocked","expired","action_mismatch"].includes(data.status))return deny(409,data.status);
  if(["quota_exceeded","rate_limited"].includes(data.status))return deny(429,data.status);
  if(input.operation==="issue"&&generated&&data.status==="issued"&&data.execution_allowed===false&&data.authorization_id===input.authorization_id&&data.binding_digest===input.binding_digest&&typeof data.permit_id==="string"&&DECISION_ID.test(data.permit_id)&&Date.parse(data.expires_at)>Date.now())return reply(201,{status:"issued",permit_id:data.permit_id,authorization_id:data.authorization_id,binding_digest:data.binding_digest,expires_at:data.expires_at,permit_token:generated.token,execution_allowed:false,approval_status:"consumption_required"});
  if(input.operation==="consume"&&isPositiveConsumeReceipt(data,input))return reply(200,{status:"consumed",permit_id:data.permit_id,authorization_id:data.authorization_id,binding_digest:data.binding_digest,action_digest:data.action_digest,expires_at:data.expires_at,consumed_at:data.consumed_at,execution_allowed:true,execution_status:"not_observed"});
  if(input.operation==="revoke"&&data.status==="revoked"&&data.execution_allowed===false&&data.permit_id===input.permit_id)return reply(200,{status:"revoked",permit_id:data.permit_id,execution_allowed:false});
  return deny(503,"execution_unavailable");
 }catch{return deny(503,"execution_unavailable");}
});
