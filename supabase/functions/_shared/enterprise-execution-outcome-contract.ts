import {DECISION_ID} from "./enterprise-decision-contract.ts";
import {importActionSourceKey} from "./enterprise-action-verification-contract.ts";
const HEX64=/^[0-9a-f]{64}$/,HEX128=/^[0-9a-f]{128}$/,UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
function str(v:unknown,re:RegExp){if(typeof v!=="string"||!re.test(v))throw Error("invalid_input");return v;}
function uuid(v:unknown){return str(v,DECISION_ID).toLowerCase();}
export function parseExecutionOutcome(v:unknown){
 if(!v||typeof v!=="object"||Array.isArray(v))throw Error("invalid_input");
 const d=v as Record<string,unknown>,kind=d.operation==="report"?"executor":d.operation==="observe"?"signed_source":null;
 if(!kind)throw Error("invalid_input");
 const keys=["operation","permit_id","authorization_id","binding_digest","action_digest","outcome","result_digest","observed_at","source_reference",...(kind==="signed_source"?["signature_hex"]:[])];
 if(Object.keys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)))throw Error("invalid_input");
 if(d.outcome!=="succeeded"&&d.outcome!=="failed"&&d.outcome!=="unknown")throw Error("invalid_input");
 const observed=str(d.observed_at,UTC);
 if(!Number.isFinite(Date.parse(observed))||new Date(observed).toISOString()!==observed)throw Error("invalid_input");
 if(typeof d.source_reference!=="string"||!d.source_reference.length||d.source_reference.length>500||d.source_reference!==d.source_reference.trim()||/[\u0000-\u001f]/.test(d.source_reference))throw Error("invalid_input");
 return {kind,input:{permit_id:uuid(d.permit_id),authorization_id:uuid(d.authorization_id),binding_digest:str(d.binding_digest,HEX64),action_digest:str(d.action_digest,HEX64),outcome:d.outcome,result_digest:str(d.result_digest,HEX64),observed_at:observed,source_reference:d.source_reference},signature:kind==="signed_source"?str(d.signature_hex,HEX128):null} as const;
}
type Outcome=ReturnType<typeof parseExecutionOutcome>["input"];
export function executionOutcomeMessage(verifierId:string,requestId:string,i:Outcome):Uint8Array<ArrayBuffer>{
 return new TextEncoder().encode(JSON.stringify(["poddle.execution_outcome.v1",uuid(verifierId),uuid(requestId),i.permit_id,i.authorization_id,i.binding_digest,i.action_digest,i.outcome,i.result_digest,i.observed_at,i.source_reference]));
}
export async function verifyExecutionOutcome(key:string,verifierId:string,requestId:string,i:Outcome,signature:string){
 try{return HEX128.test(signature)&&await crypto.subtle.verify("Ed25519",await importActionSourceKey(key),Uint8Array.from(signature.match(/../g)??[],s=>parseInt(s,16)),executionOutcomeMessage(verifierId,requestId,i));}catch{return false;}
}
// Reporting may continue after permit issuance/consumption is switched off;
// it cannot issue, consume or revive a permit.
export function executionOutcomesEnabled(get:(key:string)=>string|undefined){
 return get("ENTERPRISE_EXECUTION_OUTCOMES_ENABLED")==="true";
}
