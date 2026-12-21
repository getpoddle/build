import {createClient} from "npm:@supabase/supabase-js@2";
import {DECISION_ID,parseDecisionSubmission,parseBundleQuery,parseAutomaticQuery,bundleSections,automaticResponseEnabled} from "../_shared/enterprise-decision-contract.ts";
import {linkedQuickEnabled,linkedQuickWorkerEnabled} from "../_shared/enterprise-quick-analysis-contract.ts";
import {executionOutcomesEnabled} from "../_shared/enterprise-execution-outcome-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const governanceEnabled=()=>Deno.env.get("ENTERPRISE_DECISION_GOVERNANCE_WORKFLOW_ENABLED")==="true"&&["DECISION_ASSURANCE","DELEGATION_OF_AUTHORITY","EVIDENCE_IDENTIFICATION"].every(p=>runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+p+"_API_ENABLED")));
Deno.serve(async req=>{
 if(req.method!=="GET"&&req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized"});
 if(Deno.env.get("ENTERPRISE_DECISION_REGISTRATION_ENABLED")!=="true"||!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_DECISION_LEDGER_API_ENABLED")))return reply(503,{error:"unavailable"});
 try{
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
  const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  let result;let automaticSubmission=false;
  if(req.method==="POST"){
   const id=req.headers.get("idempotency-key");if(!id||!DECISION_ID.test(id))return reply(400,{error:"invalid_request_id"});
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
   if(!req.body)return reply(400,{error:"invalid_input"});
   const reader=req.body.getReader(),decoder=new TextDecoder();let raw="",size=0;
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
   let submission;try{submission=parseDecisionSubmission(JSON.parse(raw));}catch{return reply(400,{error:"invalid_input"});}
   automaticSubmission=submission.workflow==="unified"||submission.workflow==="quick";
   if(automaticSubmission&&!automaticResponseEnabled(k=>Deno.env.get(k)))return reply(503,{error:"automatic_response_unavailable"});
   if(submission.workflow==="quick"){
    if(!linkedQuickWorkerEnabled(k=>Deno.env.get(k)))return reply(503,{error:"quick_workflow_unavailable"});
    result=await client.rpc("enterprise_api_start_quick_decision",{p_digest:digest,p_request:id,p_input:submission.input});
   }else if(submission.workflow==="analysis"||submission.workflow==="governance"||submission.workflow==="unified"){
    if(Deno.env.get("ENTERPRISE_DECISION_ANALYSIS_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_WAR_ROOM_ASYNC_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_WAR_ROOM_WORKER_ENABLED")!=="true")return reply(503,{error:"workflow_unavailable"});
    if(submission.workflow==="governance"||submission.workflow==="unified"){
     if(!governanceEnabled())return reply(503,{error:"governance_workflow_unavailable"});
     result=await client.rpc("enterprise_api_start_governed_analysis",{p_digest:digest,p_request:id,p_input:submission.input,p_evidence:submission.evidence});
    }else result=await client.rpc("enterprise_api_start_decision_analysis",{p_digest:digest,p_request:id,p_input:submission.input});
   }else result=await client.rpc("enterprise_api_register_decision",{p_digest:digest,p_request:id,p_input:submission.input});
  }else{
   const p=new URL(req.url).searchParams;const id=p.get("decision_id");const request=p.get("request_id");
   if(p.get("view")==="quick"){
    if(!request||!DECISION_ID.test(request)||[...p.keys()].some(k=>!["request_id","view"].includes(k)||p.getAll(k).length!==1))return reply(400,{error:"invalid_input"});
    if(!linkedQuickEnabled(k=>Deno.env.get(k)))return reply(503,{error:"quick_workflow_unavailable"});
    const read=await client.rpc("enterprise_api_read_quick_decision",{p_digest:digest,p_request:request});
    if(read.error)return reply(503,{error:"unavailable"});
    if(!read.data)return reply(404,{error:"workflow_not_found"});
    return reply(200,read.data);
   }else if(p.has("view")){
    let auto;try{auto=parseAutomaticQuery(p);}catch{return reply(400,{error:"invalid_input"});}
    if(!automaticResponseEnabled(k=>Deno.env.get(k)))return reply(503,{error:"automatic_response_unavailable"});
    const runtimeSections=bundleSections.filter(section=>{
     if(section==="analysis")return Deno.env.get("ENTERPRISE_DECISION_ANALYSIS_ENABLED")==="true"&&Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")==="true";
     const product=section==="reported_outcomes"?"outcome_intelligence":section;
     return runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+product.toUpperCase()+"_API_ENABLED"))&&(section!=="reported_outcomes"||Deno.env.get("ENTERPRISE_OUTCOME_REPORTING_ENABLED")==="true");
    });
    result=await client.rpc("enterprise_api_read_automatic_decision",{p_digest:digest,p_request:auto.request,p_decision:auto.decision,p_runtime_sections:runtimeSections,p_offset:auto.offset,p_limit:auto.limit,p_allow_governance_analysis:governanceEnabled(),p_execution_outcomes_enabled:executionOutcomesEnabled(k=>Deno.env.get(k)),p_quick_enabled:linkedQuickEnabled(k=>Deno.env.get(k))});
   }else if(p.has("include")){
    let bundle;try{bundle=parseBundleQuery(p);}catch{return reply(400,{error:"invalid_input"});}
    if(Deno.env.get("ENTERPRISE_DECISION_BUNDLE_ENABLED")!=="true")return reply(503,{error:"bundle_unavailable"});
    for(const section of bundle.sections){
     if(section==="analysis"){
      if(Deno.env.get("ENTERPRISE_DECISION_ANALYSIS_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")!=="true")return reply(503,{error:"workflow_unavailable"});
     }else{
      const product=section==="reported_outcomes"?"outcome_intelligence":section;
      if(!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+product.toUpperCase()+"_API_ENABLED")))return reply(503,{error:"bundle_unavailable"});
      if(section==="reported_outcomes"&&Deno.env.get("ENTERPRISE_OUTCOME_REPORTING_ENABLED")!=="true")return reply(503,{error:"bundle_unavailable"});
     }
    }
    const args={p_digest:digest,p_sections:bundle.sections,p_offset:bundle.offset,p_limit:bundle.limit,p_allow_governance_analysis:governanceEnabled()};
    result=bundle.request?await client.rpc("enterprise_api_read_request_bundle",{...args,p_request:bundle.request}):await client.rpc("enterprise_api_read_decision_bundle",{...args,p_decision:bundle.decision});
   }else if(request!==null){
    if(id!==null||!DECISION_ID.test(request)||p.has("offset")||p.has("limit"))return reply(400,{error:"invalid_input"});
    if(Deno.env.get("ENTERPRISE_DECISION_ANALYSIS_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")!=="true")return reply(503,{error:"workflow_unavailable"});
    const read=await client.rpc("enterprise_api_read_decision_analysis",{p_digest:digest,p_request:request});
    if(read.error)return reply(503,{error:"unavailable"});
    if(read.data?.workflow==="governance"&&!governanceEnabled())return reply(503,{error:"governance_workflow_unavailable"});
    return read.data?reply(200,read.data):reply(404,{error:"workflow_not_found"});
   }
   else {
   if(id!==null&&!DECISION_ID.test(id))return reply(400,{error:"invalid_input"});
   const offset=Number(p.get("offset")??"0"),limit=Number(p.get("limit")??"100");
   if(!Number.isInteger(offset)||offset<0||offset>100000||!Number.isInteger(limit)||limit<1||limit>100)return reply(400,{error:"invalid_pagination"});
   result=id?await client.rpc("enterprise_api_get_decision",{p_digest:digest,p_decision:id}):await client.rpc("enterprise_api_list_decisions",{p_digest:digest,p_product:"decision_ledger",p_offset:offset,p_limit:limit});
   }
  }
  if(result.error)return reply(503,{error:"unavailable"});
  const data=automaticSubmission&&result.data?.status==="running"?{...result.data,response_mode:"automatic",execution_allowed:false}:result.data;
  if(!data)return reply(404,{error:"decision_not_found"});
  switch(data.status){
   case "created":return reply(201,data);
   case "running":return new Response(JSON.stringify(data),{status:202,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Retry-After":"5"}});
   case "ok":return reply(200,data);
   case "unauthorized":return reply(req.method==="POST"?401:404,{error:req.method==="POST"?"unauthorized":"decision_not_found"});
   case "invalid_input":return reply(400,{error:"invalid_input"});
   case "duplicate":return reply(409,{error:"duplicate"});
   case "capacity_unavailable":case "quota_exceeded":case "rate_limited":return reply(429,{error:data.status});
   default:return reply(503,{error:"unavailable"});
  }
 }catch{return reply(503,{error:"unavailable"});}
});
