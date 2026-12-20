import {type SupabaseClient} from "npm:@supabase/supabase-js@2";
import {executeLinkedQuickAnalysis} from "./enterprise-quick-analysis-execution.ts";
import {linkedQuickEnabled,linkedQuickWorkerEnabled,parseLinkedQuickInput} from "./enterprise-quick-analysis-contract.ts";
import {parseDecisionSubmission} from "./enterprise-decision-contract.ts";
function check(v:unknown){if(!v)throw Error("Quick Analysis assertion failed");}
Deno.test("linked Quick Analysis is explicitly gated and does not accept governed evidence",()=>{
 check(!linkedQuickEnabled(()=>undefined));
 check(linkedQuickEnabled(()=>"true"));
 check(!linkedQuickWorkerEnabled(k=>k==="ENTERPRISE_QUICK_ANALYSIS_WORKER_ENABLED"?undefined:"true"));
 check(!linkedQuickEnabled(k=>k==="ENTERPRISE_QUICK_ANALYSIS_API_ENABLED"?"false":"true"));
 check(parseDecisionSubmission({title:"Q",description:"C",workflow:"quick"}).workflow==="quick");
 let blocked=false;try{parseDecisionSubmission({title:"Q",description:"C",workflow:"quick",evidence:[]});}catch{blocked=true;}check(blocked);
});
Deno.test("Quick worker makes one model attempt and records provider usage once",async()=>{
 const input=parseLinkedQuickInput({question:"Question",context:"Context"});
 let calls=0, usage=0;
 const client={from:(table:string)=>({insert:(row:Record<string,unknown>)=>{check(table==="enterprise_api_provider_usage"&&row.product_code==="quick_analysis"&&row.call_slot==="quick_analysis");usage++;return Promise.resolve({error:null});}})} as unknown as SupabaseClient;
 const output=await executeLinkedQuickAnalysis(client,"account","request",input,async()=>{calls++;return new Response(JSON.stringify({choices:[{message:{content:"Advisory analysis"}}],usage:{prompt_tokens:2,completion_tokens:3}}));});
 check(output.analysis==="Advisory analysis"&&output.advisory_only===true&&calls===1&&usage===1);
 for(const response of [new Response("",{status:503}),new Response(JSON.stringify({choices:[{message:{content:""}}]}))]){
  calls=0;let failed=false;try{await executeLinkedQuickAnalysis(client,"account","request",input,async()=>{calls++;return response;});}catch{failed=true;}check(failed&&calls===1);
 }
});
