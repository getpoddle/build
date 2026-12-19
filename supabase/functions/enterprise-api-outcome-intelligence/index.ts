import {createClient} from "npm:@supabase/supabase-js@2";
import {handleGovernance} from "../_shared/enterprise-api-governance.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import {DECISION_ID} from "../_shared/enterprise-decision-contract.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 const p=new URL(req.url).searchParams;
 if(req.method==="GET"&&!p.has("view"))return handleGovernance("outcome_intelligence",req);
 if(req.method!=="GET"&&req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized"});
 if(Deno.env.get("ENTERPRISE_OUTCOME_REPORTING_ENABLED")!=="true"||!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_OUTCOME_INTELLIGENCE_API_ENABLED")))return reply(503,{error:"unavailable"});
 try{
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 let result;
 if(req.method==="POST"){
  const id=req.headers.get("idempotency-key");if(!id||!DECISION_ID.test(id))return reply(400,{error:"invalid_request_id"});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
  if(!req.body)return reply(400,{error:"invalid_input"});
  const reader=req.body.getReader(),decoder=new TextDecoder();let raw="",size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
  let data;try{data=JSON.parse(raw);}catch{return reply(400,{error:"invalid_input"});}
  if(!data||typeof data!=="object"||Array.isArray(data)||typeof data.decision_id!=="string"||!DECISION_ID.test(data.decision_id))return reply(400,{error:"invalid_input"});
  const {decision_id,...input}=data;
  result=await client.rpc("enterprise_api_report_outcome",{p_digest:digest,p_request:id,p_decision:decision_id,p_input:input});
 }else{
  const id=p.get("decision_id"),offset=Number(p.get("offset")??"0"),limit=Number(p.get("limit")??"100");
  if(p.get("view")!=="reported"||!id||!DECISION_ID.test(id)||!Number.isInteger(offset)||offset<0||offset>100000||!Number.isInteger(limit)||limit<1||limit>100)return reply(400,{error:"invalid_input"});
  result=await client.rpc("enterprise_api_read_reported_outcomes",{p_digest:digest,p_decision:id,p_offset:offset,p_limit:limit});
 }
 if(result.error)return reply(503,{error:"unavailable"});
 if(!result.data)return reply(404,{error:"decision_not_found"});
 const status=result.data.status;
 if(status==="recorded")return reply(201,result.data);
 if(status==="ok")return reply(200,result.data);
 return reply(({invalid_input:400,unauthorized:404,not_found:404,duplicate:409,quota_exceeded:429,rate_limited:429} as Record<string,number>)[status]||503,{error:status==="unauthorized"||status==="not_found"?"decision_not_found":status});
 }catch{return reply(503,{error:"unavailable"});}
});
