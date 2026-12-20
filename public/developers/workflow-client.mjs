// Same-origin workflow runner. One POST only; subsequent requests are reads.
export async function runDecisionWorkflow({key,requestId,input,signal,onUpdate,fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),maxChecks=24,automatic=input?.workflow==="unified"||input?.workflow==="quick"}){
 const headers={Authorization:"Bearer "+key};
 const query="/v1/decisions?request_id="+encodeURIComponent(requestId)+(automatic?"&view=unified":"");
 async function send(path,options){
  if(signal?.aborted)throw new Error("Status checks stopped.");
  const response=await fetcher(path,{...options,signal,redirect:"error",cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error("HTTP "+response.status+" — "+(response.status===409?"Request already exists; check its status.":response.status===401?"Check credential and scopes.":response.status===404?"Request not found or inaccessible.":response.status===429?"Usage limit reached.":response.status===503?"Workflow unavailable.":"Request unsuccessful."));
  if(!data||typeof data!=="object"||data.request_id!==requestId)throw new Error("Unexpected workflow response.");
  if(automatic){
   if(data.status==="ok"){
    if(!isAutomaticRecord(data,requestId))throw Error("Unexpected unified record response.");
   }else if(data.status!=="running"||data.execution_allowed!==false||data.response_mode!=="automatic"||data.authorization_status!=="not_evaluated")throw Error("Unexpected automatic workflow response.");
  }else if(!["running","completed","failed"].includes(data.status))throw Error("Unexpected workflow response.");
  onUpdate(data);
  return data;
 }
 let data=input?await send("/v1/decisions",{method:"POST",headers:{...headers,"Content-Type":"application/json","Idempotency-Key":requestId},body:JSON.stringify({...input,workflow:input.workflow==="unified"?"unified":input.workflow==="quick"?"quick":input.workflow==="governance"?"governance":"analysis"})}):await send(query,{method:"GET",headers});
 for(let i=0;data.status==="running"&&i<maxChecks;i++){
  await sleep(i<6?5000:10000);
  data=await send(query,{method:"GET",headers});
 }
 return data;
}


// One read of selected licensed sections after a completed workflow. Never re-submit automatically.
const sectionsAllowed=new Set(["analysis","decision_trail","decision_replay","decision_map","decision_ownership","decision_assurance","decision_exposure","delegation_of_authority","evidence_identification","evidence_verification","outcome_intelligence","reported_outcomes","pattern_intelligence","governance_report"]);
function isAutomaticRecord(data,requestId){
 if(data?.status!=="ok"||data.response_mode!=="automatic"||data.request_id!==requestId||typeof data.decision_id!=="string"||data.decision?.decision_id!==data.decision_id||data.execution_allowed!==false||data.authorization_status!=="not_evaluated"||!data.sections||typeof data.sections!=="object"||Array.isArray(data.sections)||!data.coverage)return false;
 const included=data.coverage.included,omitted=data.coverage.not_included;
 if(!Array.isArray(included)||!Array.isArray(omitted)||included.length!==Object.keys(data.sections).length||new Set([...included,...omitted]).size!==sectionsAllowed.size||included.length+omitted.length!==sectionsAllowed.size)return false;
 return [...included,...omitted].every(s=>sectionsAllowed.has(s))&&included.every(s=>Object.hasOwn(data.sections,s))&&["completed","failed","not_available","not_included"].includes(data.analysis_status);
}
export async function getUnifiedDecisionRecord({key,requestId,sections,signal,fetcher=fetch}){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)||!Array.isArray(sections)||sections.length<1||sections.length>6||new Set(sections).size!==sections.length||sections.some(s=>!sectionsAllowed.has(s)))throw Error("Invalid unified record request.");
 const q=new URLSearchParams({request_id:requestId,include:sections.join(",")});
 const response=await fetcher("/v1/decisions?"+q,{method:"GET",headers:{Authorization:"Bearer "+key},signal,redirect:"error",cache:"no-store"});
 if(!response.ok)throw Error("Unified retrieval failed (HTTP "+response.status+"). No partial record returned.");
 const data=await response.json();
 if(data?.status!=="ok"||data.request_id!==requestId||typeof data.decision_id!=="string"||data.authorization_status!=="not_evaluated"||!data.sections||Object.keys(data.sections).length!==sections.length||sections.some(s=>!Object.hasOwn(data.sections,s)))throw Error("Unexpected unified record response.");
 return data;
}
