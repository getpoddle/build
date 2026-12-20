import {DECISION_ID} from "./enterprise-decision-contract.ts";
const hash=/^[0-9a-f]{64}$/;
export function parseHumanReview(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const v=value as Record<string,unknown>;
 if(v.action==="list"){
  if(Object.keys(v).some(k=>!["action","organization_id"].includes(k))||
   (v.organization_id!==undefined&&(typeof v.organization_id!=="string"||!DECISION_ID.test(v.organization_id))))throw Error("invalid_input");
  return {action:"list" as const,organization_id:typeof v.organization_id==="string"?v.organization_id.toLowerCase():null};
 }
 if(v.action!=="record"||Object.keys(v).some(k=>!["action","authorization_id","binding_digest","verdict","rationale"].includes(k))
  ||typeof v.authorization_id!=="string"||!DECISION_ID.test(v.authorization_id)||typeof v.binding_digest!=="string"||!hash.test(v.binding_digest)
  ||typeof v.verdict!=="string"||!["approve","reject","escalate"].includes(v.verdict)||typeof v.rationale!=="string"||!v.rationale.trim()||v.rationale.trim().length>2000)throw Error("invalid_input");
 return {action:"record" as const,authorization_id:v.authorization_id.toLowerCase(),binding_digest:v.binding_digest,verdict:v.verdict,rationale:v.rationale.trim()};
}
