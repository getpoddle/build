// Signed source-observation protocol. All cryptographic material stays server-side.
// Canonical message is UTF-8 compact JSON array; no ambiguity from property order.
import {DECISION_ID} from "./enterprise-decision-contract.ts";
const HEX64=/^[0-9a-f]{64}$/;
const HEX128=/^[0-9a-f]{128}$/;
const UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
function obj(x:unknown,keys:string[]):Record<string,unknown>{
 if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))throw Error("invalid_input");
 return x as Record<string,unknown>;
}
function str(x:unknown,re:RegExp):string{if(typeof x!=="string"||!re.test(x))throw Error("invalid_input");return x;}
function bounded(x:unknown,n:number):string{
 if(typeof x!=="string"||x.length<1||x.length>n||x.trim()!==x||/[\u0000-\u001f]/.test(x))throw Error("invalid_input");
 return x;
}
function uuid(x:unknown):string{return str(x,DECISION_ID).toLowerCase();}
export function parseActionVerifier(x:unknown){
 const o=obj(x,["name","authority_reference","public_key_hex"]);
 const public_key_hex=str(o.public_key_hex,HEX64);
 if(public_key_hex==="0".repeat(64))throw Error("invalid_input");
 return {name:bounded(o.name,100),authority_reference:bounded(o.authority_reference,500),public_key_hex};
}
export function parseActionObservation(x:unknown){
 const o=obj(x,["authorization_id","binding_digest","observed_at","source_reference","observed_action","signature_hex"]);
 const a=obj(o.observed_action,["action_code","amount_minor","currency","external_reference","action_digest"]);
 const t=str(o.observed_at,UTC);
 if(!Number.isFinite(Date.parse(t))||new Date(t).toISOString()!==t)throw Error("invalid_input");
 if(typeof a.amount_minor!=="number"||!Number.isSafeInteger(a.amount_minor)||a.amount_minor<0||a.amount_minor>1000000000000)throw Error("invalid_input");
 return {
  input:{authorization_id:uuid(o.authorization_id),binding_digest:str(o.binding_digest,HEX64),observed_at:t,source_reference:bounded(o.source_reference,500),
  observed_action:{action_code:str(a.action_code,/^[a-z][a-z0-9_.-]{2,79}$/),amount_minor:a.amount_minor,currency:str(a.currency,/^[A-Z]{3}$/),external_reference:bounded(a.external_reference,500),action_digest:str(a.action_digest,HEX64)}},
  signature_hex:str(o.signature_hex,HEX128)
 };
}
export type ObservationInput=ReturnType<typeof parseActionObservation>["input"];
export function actionObservationMessage(verifierId:string,requestId:string,i:ObservationInput):Uint8Array<ArrayBuffer>{
 const a=i.observed_action;
 return new TextEncoder().encode(JSON.stringify(["poddle.action_observation.v1",uuid(verifierId),uuid(requestId),i.authorization_id,i.binding_digest,i.observed_at,i.source_reference,a.action_code,a.amount_minor,a.currency,a.external_reference,a.action_digest]));
}
function bytes(hex:string):Uint8Array<ArrayBuffer>{return Uint8Array.from(hex.match(/../g)??[],s=>parseInt(s,16));}
export async function importActionSourceKey(hex:string):Promise<CryptoKey>{
 if(!HEX64.test(hex)||hex==="0".repeat(64))throw Error("invalid_input");
 return await crypto.subtle.importKey("raw",bytes(hex),"Ed25519",false,["verify"]);
}
export async function verifyActionObservation(publicKey:string,verifierId:string,requestId:string,i:ObservationInput,signature:string):Promise<boolean>{
 try{
  if(!HEX128.test(signature))return false;
  return await crypto.subtle.verify("Ed25519",await importActionSourceKey(publicKey),bytes(signature),actionObservationMessage(verifierId,requestId,i));
 }catch{return false;}
}
export function actionVerificationEnabled(get:(key:string)=>string|undefined):boolean{
 return ["ENTERPRISE_AGENT_ACTION_VERIFICATION_ENABLED","ENTERPRISE_AGENT_GOVERNANCE_ENABLED","ENTERPRISE_AGENT_POLICY_BINDING_ENABLED","ENTERPRISE_EVIDENCE_REVIEWS_ENABLED"].every(k=>get(k)==="true");
}
