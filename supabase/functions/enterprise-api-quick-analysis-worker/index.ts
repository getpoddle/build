import {createClient} from "npm:@supabase/supabase-js@2";
import {executeLinkedQuickAnalysis} from "../_shared/enterprise-quick-analysis-execution.ts";
import {linkedQuickWorkerEnabled,parseLinkedQuickInput} from "../_shared/enterprise-quick-analysis-contract.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function equalSecret(a:string,b:string){
 const enc=new TextEncoder(),x=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(a))),y=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(b)));
 let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const secret=Deno.env.get("ENTERPRISE_QUICK_ANALYSIS_WORKER_SECRET");
 if(!secret||secret.length<32||!await equalSecret(req.headers.get("authorization")||"","Bearer "+secret))return reply(401,{error:"unauthorized"});
 if(!linkedQuickWorkerEnabled(k=>Deno.env.get(k)))return reply(503,{error:"unavailable"});
 try{
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const recovery=await client.rpc("enterprise_api_recover_quick_jobs");
 if(recovery.error)return reply(503,{error:"recovery_failed"});
 const {data,error}=await client.rpc("enterprise_api_claim_quick_job");
 if(error)return reply(503,{error:"claim_failed"});
 const j=data?.[0];if(!j)return reply(200,{status:"idle"});
 let result=null;
 try{
  const fresh=await client.rpc("enterprise_api_quick_claim_current",{p_job:j.id,p_claim:j.claim_token});
  if(!fresh.error&&fresh.data===true&&linkedQuickWorkerEnabled(k=>Deno.env.get(k)))result=await executeLinkedQuickAnalysis(client,j.account_id,j.request_id,parseLinkedQuickInput(j.input));
 }catch{/* No automatic provider retry, even after unknown billing outcome. */}
 if(!linkedQuickWorkerEnabled(k=>Deno.env.get(k)))result=null;
 const finish=await client.rpc("enterprise_api_finish_quick_job",{p_job:j.id,p_claim:j.claim_token,p_result:result});
 if(finish.error||!["completed","failed"].includes(finish.data))return reply(503,{error:"completion_unconfirmed"});
 return reply(200,{status:finish.data});
 }catch{return reply(503,{error:"worker_unavailable"});}
});
