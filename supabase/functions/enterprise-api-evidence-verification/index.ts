import {createClient} from "npm:@supabase/supabase-js@2";
import {handleGovernance} from "../_shared/enterprise-api-governance.ts";
import {DECISION_ID} from "../_shared/enterprise-decision-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 const params=new URL(req.url).searchParams;
 if(req.method==="GET"&&!params.has("claim_id"))return handleGovernance("evidence_verification",req);
 if(req.method!=="GET"&&req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized"});
 if(Deno.env.get("ENTERPRISE_EVIDENCE_REVIEWS_ENABLED")!=="true"||!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_EVIDENCE_VERIFICATION_API_ENABLED")))return reply(503,{error:"unavailable"});
 const did=params.get("decision_id"),cid=params.get("claim_id");
 if(!did||!cid||!DECISION_ID.test(did)||!DECISION_ID.test(cid)||[...params.keys()].length!==2)return reply(400,{error:"invalid_input"});
 try{
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  let result;
  if(req.method==="GET"){
   result=await client.rpc("enterprise_api_read_evidence_reviews",{p_digest:digest,p_decision:did,p_claim:cid});
  }else{
   const id=req.headers.get("idempotency-key");
   if(!id||!DECISION_ID.test(id))return reply(400,{error:"invalid_input"});
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
   const reader=req.body?.getReader();if(!reader)return reply(400,{error:"invalid_input"});
   const decoder=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return reply(400,{error:"invalid_input"});}
   let input;try{input=JSON.parse(raw);}catch{return reply(400,{error:"invalid_input"});}
   if(!input||typeof input!=="object"||Array.isArray(input))return reply(400,{error:"invalid_input"});
   result=await client.rpc("enterprise_api_record_evidence_review",{p_digest:digest,p_request:id,p_decision:did,p_claim:cid,p_input:input});
  }
  if(result.error)return reply(503,{error:"unavailable"});
  const data=result.data;
  if(!data||data.status==="unauthorized")return reply(404,{error:"claim_not_found"});
  if(data.status==="invalid_input")return reply(400,{error:"invalid_input"});
  if(data.status==="duplicate"||data.status==="claim_changed")return reply(409,{error:data.status});
  if(data.status==="quota_exceeded"||data.status==="rate_limited")return reply(429,{error:data.status});
  if(data.authorization_status==="not_evaluated"&&data.status===(req.method==="GET"?"ok":"recorded"))return reply(req.method==="GET"?200:201,data);
  return reply(503,{error:"unavailable"});
 }catch{return reply(503,{error:"unavailable"});}
});
