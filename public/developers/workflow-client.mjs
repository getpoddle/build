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
