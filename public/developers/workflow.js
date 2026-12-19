import {runDecisionWorkflow,getUnifiedDecisionRecord} from "./workflow-client.mjs";
const el=id=>document.getElementById("workflow-"+id);
let controller=null,activeDecision=null;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function update(data){
 activeDecision=uuid.test(data.decision_id||'')?data.decision_id:null;
 el("next").hidden=!activeDecision;
 el("ledger").textContent="Registered · "+data.decision_id;
 el("analysis").textContent=data.status==="completed"?(data.analysis_recorded?"Completed · recorded in decision trail":"Completed · decision-trail attribution not confirmed"):data.status==="failed"?"Failed":"Queued or running";
 el("status").textContent=data.status==="completed"?"Analysis completed.":data.status==="failed"?"Analysis failed. No automatic retry.":"Analysis in progress…";
 const g=data.governance_preflight;
 el("governance").textContent=g?({review_required:"Review required",no_applicable_policy:"No applicable policy — authorization not evaluated",preflight_complete:"Preflight complete — not approval"}[g.status]||"Unknown"):"Not requested";
 el("blockers").replaceChildren();
 if(g&&Array.isArray(g.blockers)&&g.blockers.length){
  const heading=document.createElement("h4");heading.textContent="Requirements to resolve";el("blockers").append(heading);
  const list=document.createElement("ul");
  for(const item of g.blockers){const li=document.createElement("li");li.textContent=String(item.code||"REVIEW_REQUIRED").replaceAll("_"," ").toLowerCase();list.append(li);}
  el("blockers").append(list);
 }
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
 const mode=el("mode").value;
 const input=start?{title:el("title").value.trim(),description:el("context").value.trim(),workflow:mode,...(mode==="governance"?{category:el("category").value,evidence:el("evidence").value.trim()?[{statement:el("evidence").value.trim(),...(el("source").value.trim()?{source_reference:el("source").value.trim()}:{})}]:[]}:{})}:undefined;
 if(start&&mode==="governance"&&el("source").value.trim()&&!el("evidence").value.trim()){el("status").textContent="Enter a supporting claim for its source reference.";return;}
 if(start&&(!input.title||!input.description)){el("status").textContent="Enter the question and context.";return;}
 const sections=el("final-record").value.split(",").filter(Boolean);
 const key=el("key").value.trim();el("key").value="";el("request").value=requestId;
 el("start").disabled=el("check").disabled=true;el("stop").disabled=false;
 el("status").textContent=start?"Submitting decision…":"Checking existing request…";
 for(const field of ["summary","recommendation","result"])el(field).textContent="";
 el("blockers").replaceChildren();el("governance").textContent="Awaiting confirmation";el("ledger").textContent="Awaiting confirmation";el("analysis").textContent="Awaiting confirmation";
 activeDecision=null;el("next").hidden=true;
 controller=new AbortController();
 try{
  const result=await runDecisionWorkflow({key,requestId,input,signal:controller.signal,onUpdate:update});
  if(result.status==="running")el("status").textContent="Still running. Use the existing request ID to check later.";
  if(result.status==="completed"&&sections.length){
   el("status").textContent="Analysis completed. Retrieving the selected unified record…";
   try{
    const record=await getUnifiedDecisionRecord({key,requestId,sections,signal:controller.signal});
    if(record.decision_id!==result.decision_id)throw Error("Decision correlation mismatch.");
    el("result").textContent=JSON.stringify(record,null,2);
    el("status").textContent="Analysis completed. Unified record includes "+sections.length+" selected section(s). Not execution approval.";
   }catch(error){el("status").textContent="Analysis completed. "+(error instanceof Error?error.message:"Unified retrieval interrupted.")+" Retain the request ID; do not resubmit the decision.";}
  }
 }catch(err){
  el("status").textContent=(controller.signal.aborted?"Status checks stopped.":err instanceof Error?err.message:"Connection interrupted.")+" Retain the request ID; do not resubmit if the outcome is uncertain.";
 }finally{controller=null;el("start").disabled=el("check").disabled=false;el("stop").disabled=true;el("consent").checked=false;}
}
el("mode").addEventListener("change",()=>{const governed=el("mode").value==="governance";el("governance-inputs").hidden=!governed;el("scope").textContent=governed?"Requires five scopes: Decision Ledger, War Room, Decision Assurance, Delegation of Authority and Evidence Identification. Supporting claims are not verified; actual approval is separate.":"Requires Decision Ledger and War Room.";});
el("form").addEventListener("submit",event=>{event.preventDefault();void run(true);});
el("check").addEventListener("click",()=>void run(false));
el("stop").addEventListener("click",()=>controller?.abort());
el("start").disabled=el("check").disabled=false;

el("record-link").addEventListener("click",()=>{if(activeDecision){document.getElementById("bundle-id-type").value="decision_id";document.getElementById("bundle-decision").value=activeDecision;}});
el("outcome-link").addEventListener("click",()=>{if(activeDecision)document.getElementById("outcome-decision").value=activeDecision;});

el("agent-link").addEventListener("click",()=>{if(activeDecision)document.getElementById("agent-decision").value=activeDecision;});
