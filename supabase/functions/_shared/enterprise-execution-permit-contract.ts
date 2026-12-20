import {DECISION_ID} from "./enterprise-decision-contract.ts";
import {parseAgentAction} from "./enterprise-agent-contract.ts";
import {actionVerificationEnabled} from "./enterprise-action-verification-contract.ts";
const HEX64=/^[0-9a-f]{64}$/;
const TOKEN=/^pdl_exec_[0-9a-f]{64}$/;
function exact(value:unknown,keys:string[]):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))throw Error("invalid_input");
 return value as Record<string,unknown>;
}
function matched(v:unknown,re:RegExp):string{if(typeof v!=="string"||!re.test(v))throw Error("invalid_input");return v;}
const uuid=(v:unknown)=>matched(v,DECISION_ID).toLowerCase();
export function parseExecutionPermit(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const kind=(value as Record<string,unknown>).operation;
 if(kind==="issue"){
  const i=exact(value,["operation","authorization_id","binding_digest"]);
  return {operation:kind,authorization_id:uuid(i.authorization_id),binding_digest:matched(i.binding_digest,HEX64)} as const;
 }
 if(kind==="revoke"){
  const i=exact(value,["operation","permit_id"]);
  return {operation:kind,permit_id:uuid(i.permit_id)} as const;
 }
 if(kind==="consume"){
  const i=exact(value,["operation","permit_id","permit_token","binding_digest","action"]);
  const a=exact(i.action,["action_code","amount_minor","currency","external_reference","action_digest"]);
  // Do not trim the execution payload; it must equal the captured exact action.
  const parsed=parseAgentAction({decision_id:"00000000-0000-4000-8000-000000000001",...a}).action;
  if(parsed.external_reference!==a.external_reference)throw Error("invalid_input");
  return {operation:kind,permit_id:uuid(i.permit_id),permit_token:matched(i.permit_token,TOKEN),binding_digest:matched(i.binding_digest,HEX64),action:parsed} as const;
 }
 throw Error("invalid_input");
}
export function executionPermitsEnabled(get:(key:string)=>string|undefined):boolean{
 return actionVerificationEnabled(get)&&get("ENTERPRISE_AGENT_HUMAN_REVIEW_ENABLED")==="true"&&get("ENTERPRISE_AGENT_EXECUTION_PERMITS_ENABLED")==="true";
}
export async function hashPermitToken(value:string):Promise<string>{
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function generatePermitToken(){
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 const token="pdl_exec_"+Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
 return {token,digest:await hashPermitToken(token)};
}
// The only positive public response is an unexpired, exact consume receipt.
// Issuance, recovery, revoke, duplicate and ambiguous responses stay false.
export function isPositiveConsumeReceipt(data:unknown,input:Extract<ReturnType<typeof parseExecutionPermit>,{operation:"consume"}>,now=Date.now()):boolean{
 if(!data||typeof data!=="object")return false;
 const d=data as Record<string,unknown>;
 const expiry=typeof d.expires_at==="string"?Date.parse(d.expires_at):NaN;
 const consumed=typeof d.consumed_at==="string"?Date.parse(d.consumed_at):NaN;
 return d.status==="consumed"&&d.execution_allowed===true&&d.execution_status==="not_observed"&&d.permit_id===input.permit_id&&typeof d.authorization_id==="string"&&DECISION_ID.test(d.authorization_id)
  &&d.binding_digest===input.binding_digest&&d.action_digest===input.action.action_digest&&Number.isFinite(expiry)&&Number.isFinite(consumed)&&consumed<=now+1000&&expiry>now&&expiry>consumed&&expiry-consumed<=30000;
}
