// Human app sessions only. The organization API credential cannot act as a human.
import {createClient} from "npm:@supabase/supabase-js@2";
import {parseHumanReview} from "../_shared/enterprise-human-review-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import {agentScopes} from "../_shared/enterprise-agent-contract.ts";
import {actionVerificationEnabled} from "../_shared/enterprise-action-verification-contract.ts";
Deno.serve(async req=>{
 const origin=req.headers.get("origin");
 const allowed=(Deno.env.get("ENTERPRISE_API_ADMIN_ORIGINS")||"https://poddleme.com,https://www.poddleme.com").split(",").map(x=>x.trim());
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",...(origin&&allowed.includes(origin)?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!allowed.includes(origin))return reply(403,{error:"forbidden"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 if(!["ENTERPRISE_AGENT_HUMAN_REVIEW_ENABLED","ENTERPRISE_AGENT_GOVERNANCE_ENABLED","ENTERPRISE_AGENT_POLICY_BINDING_ENABLED","ENTERPRISE_EVIDENCE_REVIEWS_ENABLED"].every(k=>Deno.env.get(k)==="true")
 ||![...agentScopes,"evidence_verification"].every(p=>runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+p.toUpperCase()+"_API_ENABLED"))))return reply(503,{error:"review_unavailable"});
 try{
  const authorization=req.headers.get("authorization");
  if(!authorization?.startsWith("Bearer ")||authorization.startsWith("Bearer pdl_live_"))return reply(401,{error:"unauthorized"});
  const userClient=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{auth:{persistSession:false},global:{headers:{Authorization:authorization}}});
  const {data:{user},error:authError}=await userClient.auth.getUser();
  if(authError||!user||user.is_anonymous===true)return reply(401,{error:"unauthorized"});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
  const reader=req.body?.getReader();if(!reader)return reply(400,{error:"invalid_input"});
  const decoder=new TextDecoder();let raw="",size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>12288){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
  let input;try{input=parseHumanReview(JSON.parse(raw));}catch{return reply(400,{error:"invalid_input"});}
  const service=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const observation=actionVerificationEnabled(k=>Deno.env.get(k));
  const result=input.action==="list"?await service.rpc(observation?"enterprise_api_list_bound_human_reviews_with_observation":"enterprise_api_list_bound_human_reviews",{p_actor:user.id,p_organization:input.organization_id}):
   await service.rpc(observation?"enterprise_api_record_bound_human_review_with_observation":"enterprise_api_record_bound_human_review",{p_actor:user.id,p_authorization:input.authorization_id,p_binding_digest:input.binding_digest,p_verdict:input.verdict,p_rationale:input.rationale});
  if(result.error)return reply(503,{error:"review_unavailable"});
  const data=result.data;
  if(!data)return reply(404,{error:"review_not_found"});
  if(data.execution_allowed!==false)return reply(503,{error:"review_unavailable"});
  if(data.status==="invalid_input")return reply(400,{error:"invalid_input"});
  if(["duplicate","stale","blocked"].includes(data.status))return reply(409,{error:data.status,execution_allowed:false});
  if(input.action==="list"&&data.status==="ok"&&Array.isArray(data.reviews))return reply(200,data);
  if(input.action==="record"&&data.status==="recorded"&&data.human_review?.execution_allowed===false)return reply(201,data);
  return reply(503,{error:"review_unavailable"});
 }catch{return reply(503,{error:"review_unavailable"});}
});
