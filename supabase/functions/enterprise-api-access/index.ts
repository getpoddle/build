import {createClient} from "npm:@supabase/supabase-js@2";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method!=="GET")return reply(405,{error:"method_not_allowed"});
 const token=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!token)return reply(401,{error:"unauthorized"});
 // The independently installed database reader is the release gate; an explicit false still disables access.
 if(!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_ACCESS_SUMMARY_ENABLED")))return reply(503,{error:"unavailable"});
 try{
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const {data,error}=await client.rpc("enterprise_api_read_access",{p_digest:digest});
 if(error)return reply(503,{error:"unavailable"});
 if(!data)return reply(401,{error:"unauthorized"});
 // Contract and database eligibility are not a live health check.
 const agentEnabled=Deno.env.get("ENTERPRISE_AGENT_GOVERNANCE_ENABLED")==="true";
 const agent=agentEnabled?await client.rpc("enterprise_api_agent_profile",{p_digest:digest}):{data:null,error:null};
 if(agent.error)return reply(503,{error:"unavailable"});
 const caps=(data.capabilities as Array<{code:string}>).map(c=>({...c,runtime_override_permits:runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+c.code.toUpperCase()+"_API_ENABLED"))}));
 return reply(200,{...data,agent:agent.data,capabilities:caps,runtime_health:"not_checked",workflow_flags:{agent_governance:agentEnabled,bundle:Deno.env.get("ENTERPRISE_DECISION_BUNDLE_ENABLED")==="true",registration:Deno.env.get("ENTERPRISE_DECISION_REGISTRATION_ENABLED")==="true",analysis:Deno.env.get("ENTERPRISE_DECISION_ANALYSIS_ENABLED")==="true",governance:Deno.env.get("ENTERPRISE_DECISION_GOVERNANCE_WORKFLOW_ENABLED")==="true",outcome_reporting:Deno.env.get("ENTERPRISE_OUTCOME_REPORTING_ENABLED")==="true"}});
 }catch{return reply(503,{error:"unavailable"});}
});
