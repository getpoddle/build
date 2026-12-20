import {DECISION_ID} from "./enterprise-decision-contract.ts";
import {runtimeOverrideAllows} from "./enterprise-api-release.ts";
const HASH=/^[0-9a-f]{64}$/;
export function outcomeReviewEnabled(get:(key:string)=>string|undefined){
 return get("ENTERPRISE_EXECUTION_OUTCOMES_ENABLED")==="true"&&get("ENTERPRISE_EXECUTION_OUTCOME_REVIEW_ENABLED")==="true"&&runtimeOverrideAllows(get("ENTERPRISE_OUTCOME_INTELLIGENCE_API_ENABLED"));
}
function exact(v:Record<string,unknown>,keys:string[]){if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Error("invalid_input");}
function id(v:unknown){if(typeof v!=="string"||!DECISION_ID.test(v))throw Error("invalid_input");return v.toLowerCase();}
function text(v:unknown,limit:number){if(typeof v!=="string"||!v.trim()||v.trim().length>limit)throw Error("invalid_input");return v.trim();}
export function parseOutcomeReview(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const v=value as Record<string,unknown>;
 if(v.action==="list"){
  const has=Object.hasOwn(v,"organization_id");exact(v,has?["action","organization_id"]:["action"]);
  return {action:"list",organization_id:has?id(v.organization_id):null} as const;
 }
 if(v.action!=="record")throw Error("invalid_input");
 exact(v,["action","permit_id","review_digest","selected_receipt_id","rationale","evidence_reference"]);
 if(typeof v.review_digest!=="string"||!HASH.test(v.review_digest))throw Error("invalid_input");
 return {action:"record",permit_id:id(v.permit_id),review_digest:v.review_digest,selected_receipt_id:v.selected_receipt_id===null?null:id(v.selected_receipt_id),rationale:text(v.rationale,2000),evidence_reference:text(v.evidence_reference,500)} as const;
}
