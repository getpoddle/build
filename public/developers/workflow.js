import {runDecisionWorkflow} from "./workflow-client.mjs";
const el=id=>document.getElementById("workflow-"+id);
let controller=null;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function update(data){
 el("ledger").textContent="Registered · "+data.decision_id;
 el("analysis").textContent=data.status==="completed"?(data.analysis_recorded?"Completed · recorded in decision trail":"Completed · decision-trail attribution not confirmed"):data.status==="failed"?"Failed":"Queued or running";
 el("status").textContent=data.status==="completed"?"Analysis completed.":data.status==="failed"?"Analysis failed. No automatic retry.":"Analysis in progress…";
 const synthesis=data.result?.synthesis;
 el("summary").textContent=typeof synthesis?.executive_summary==="string"?synthesis.executive_summary:"";
 el("recommendation").textContent=typeof synthesis?.recommendation==="string"?"Recommendation: "+synthesis.recommendation:"";
 el("result").textContent=JSON.stringify(data,null,2);
}
async function run(start){
 if(controller)return;
 if(!el("key").value.trim()||!el("consent").checked){el("status").textContent="Enter a restricted test key and authorize usage.";return;}
 const requestId=start?crypto.randomUUID():el("request").value.trim().toLowerCase();
 if(!uuid.test(requestId)){el("status").textContent="Enter a valid existing request UUID.";return;}
 const input=start?{title:el("title").value.trim(),description:el("context").value.trim()}:undefined;
 if(start&&(!input.title||!input.description)){el("status").textContent="Enter the question and context.";return;}
 const key=el("key").value.trim();el("key").value="";el("request").value=requestId;
 el("start").disabled=el("check").disabled=true;el("stop").disabled=false;
 el("status").textContent=start?"Submitting decision…":"Checking existing request…";
 for(const field of ["summary","recommendation","result"])el(field).textContent="";
 el("ledger").textContent="Awaiting confirmation";el("analysis").textContent="Awaiting confirmation";
 controller=new AbortController();
 try{
  const result=await runDecisionWorkflow({key,requestId,input,signal:controller.signal,onUpdate:update});
  if(result.status==="running")el("status").textContent="Still running. Use the existing request ID to check later.";
 }catch(err){
  el("status").textContent=(controller.signal.aborted?"Status checks stopped.":err instanceof Error?err.message:"Connection interrupted.")+" Retain the request ID; do not resubmit if the outcome is uncertain.";
 }finally{controller=null;el("start").disabled=el("check").disabled=false;el("stop").disabled=true;el("consent").checked=false;}
}
el("form").addEventListener("submit",event=>{event.preventDefault();void run(true);});
el("check").addEventListener("click",()=>void run(false));
el("stop").addEventListener("click",()=>controller?.abort());
el("start").disabled=el("check").disabled=false;
