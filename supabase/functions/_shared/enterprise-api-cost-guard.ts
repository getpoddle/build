// Enterprise API only; does not change model selection or the invitation-only app.
export type CostStage = "quick" | "agent" | "agent_retry" | "synthesis";
const bounds:Record<CostStage,{bytes:number;output:number}> = {
  quick:{bytes:131072,output:4096},agent:{bytes:131072,output:4096},
  agent_retry:{bytes:131072,output:6144},synthesis:{bytes:262144,output:4096},
};
export function boundedProviderBody(stage:CostStage,body:{messages:{role:string;content:string}[];max_completion_tokens:number;response_format?:{type:string}}):string {
 const bound=bounds[stage];
 if(!bound||!Number.isSafeInteger(body.max_completion_tokens)||body.max_completion_tokens<=0||body.max_completion_tokens>bound.output)throw Error("provider_output_budget_exceeded");
 if(!Array.isArray(body.messages)||body.messages.some(m=>typeof m.content!=="string"))throw Error("invalid_provider_messages");
 const encoded=JSON.stringify(body);
 if(new TextEncoder().encode(encoded).byteLength>bound.bytes)throw Error("provider_input_budget_exceeded");
 return encoded;
}
// Synchronous reservation makes concurrent agents share two retries. No partial synthesis on exhaustion.
export function createWarRoomRetryBudget(){
 let used=0;return ()=>{if(used>=2)return false;used++;return true;};
}
