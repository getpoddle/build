// Server-only gateway helper. Call only after validating the request payload
// and confirming that an actual product handler exists.
export async function reserveEnterpriseRequest(client: {rpc: (name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>}, request:Request, product:string, beginSession=false, queueInput?: {question:string;context?:string;decision_id?:string}) {
 const token=request.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 const requestId=request.headers.get("idempotency-key");
 if(!token)return {status:"unauthorized",http:401};
 if(!requestId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))return {status:"invalid_request_id",http:400};
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 const digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
 const linkedDecision=queueInput?.decision_id;
 const input=queueInput?{question:queueInput.question,...(queueInput.context!==undefined?{context:queueInput.context}:{})}:undefined;
 const {data,error}=await (linkedDecision&&beginSession&&product==="war_room"?client.rpc("enterprise_api_enqueue_linked_war_room",{p_digest:digest,p_request:requestId,p_input:input,p_decision:linkedDecision}):queueInput&&beginSession&&product==="war_room"?client.rpc("enterprise_api_enqueue_war_room",{p_digest:digest,p_request:requestId,p_input:input}):beginSession&&product==="war_room"?client.rpc("enterprise_api_begin_war_room",{p_digest:digest,p_request:requestId}):client.rpc("enterprise_api_reserve_request",{p_digest:digest,p_product:product,p_request:requestId}));
 if(error||!data||typeof data!=="object")return {status:"unavailable",http:503};
 const result=data as {status:string;account_id?:string;key_id?:string;remaining?:number;session_id?:string;decision_id?:string};
 switch(result.status){
 case "accepted": return result.account_id&&result.key_id&&(!beginSession||result.session_id)&&(!linkedDecision||result.decision_id===linkedDecision)?{...result,http:200}:{status:"unavailable",http:503};
 case "invalid_input":return {status:result.status,http:400};
 case "unauthorized":return {status:result.status,http:401};
 case "duplicate":return {status:result.status,http:409};
 case "quota_exceeded":case "rate_limited":return {status:result.status,http:429};
 default:return {status:"unavailable",http:503};
 }
}
