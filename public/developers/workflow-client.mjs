// Same-origin workflow runner. One POST only; subsequent requests are reads.
export async function runDecisionWorkflow({key,requestId,input,signal,onUpdate,fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),maxChecks=24}){
 const headers={Authorization:"Bearer "+key};
 const query="/v1/decisions?request_id="+encodeURIComponent(requestId);
 async function send(path,options){
  if(signal?.aborted)throw new Error("Status checks stopped.");
  const response=await fetcher(path,{...options,signal,redirect:"error",cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error("HTTP "+response.status+" — "+(response.status===409?"Request already exists; check its status.":response.status===401?"Check credential and scopes.":response.status===404?"Request not found or inaccessible.":response.status===429?"Usage limit reached.":response.status===503?"Workflow unavailable.":"Request unsuccessful."));
  if(!data||typeof data!=="object"||data.request_id!==requestId||!["running","completed","failed"].includes(data.status))throw new Error("Unexpected workflow response.");
  onUpdate(data);
  return data;
 }
 let data=input?await send("/v1/decisions",{method:"POST",headers:{...headers,"Content-Type":"application/json","Idempotency-Key":requestId},body:JSON.stringify({...input,workflow:input.workflow==="governance"?"governance":"analysis"})}):await send(query,{method:"GET",headers});
 for(let i=0;data.status==="running"&&i<maxChecks;i++){
  await sleep(i<6?5000:10000);
  data=await send(query,{method:"GET",headers});
 }
 return data;
}


// One read of selected licensed sections after a completed workflow. Never re-submit automatically.
const sectionsAllowed=new Set(["analysis","decision_trail","decision_replay","decision_map","decision_ownership","decision_assurance","decision_exposure","delegation_of_authority","evidence_identification","evidence_verification","outcome_intelligence","reported_outcomes","pattern_intelligence","governance_report"]);
export async function getUnifiedDecisionRecord({key,requestId,sections,signal,fetcher=fetch}){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)||!Array.isArray(sections)||sections.length<1||sections.length>6||new Set(sections).size!==sections.length||sections.some(s=>!sectionsAllowed.has(s)))throw Error("Invalid unified record request.");
 const q=new URLSearchParams({request_id:requestId,include:sections.join(",")});
 const response=await fetcher("/v1/decisions?"+q,{method:"GET",headers:{Authorization:"Bearer "+key},signal,redirect:"error",cache:"no-store"});
 if(!response.ok)throw Error("Unified retrieval failed (HTTP "+response.status+"). No partial record returned.");
 const data=await response.json();
 if(data?.status!=="ok"||data.request_id!==requestId||typeof data.decision_id!=="string"||data.authorization_status!=="not_evaluated"||!data.sections||Object.keys(data.sections).length!==sections.length||sections.some(s=>!Object.hasOwn(data.sections,s)))throw Error("Unexpected unified record response.");
 return data;
}
