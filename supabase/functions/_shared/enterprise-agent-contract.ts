import {DECISION_ID,categories} from "./enterprise-decision-contract.ts";
const actionCode=/^[a-z][a-z0-9_.-]{2,79}$/;
const currency=/^[A-Z]{3}$/;
const digest=/^[0-9a-f]{64}$/;
export const agentScopes=["decision_ledger","decision_assurance","delegation_of_authority"] as const;
function record(value:unknown,keys:string[]):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw Error("invalid_input");
 return value as Record<string,unknown>;
}
function bounded(x:unknown,max:number):string{if(typeof x!=="string"||!x.trim()||x.trim().length>max)throw Error("invalid_input");return x.trim();}
function matching(x:unknown,re:RegExp):string{if(typeof x!=="string"||!re.test(x))throw Error("invalid_input");return x;}
function amount(x:unknown):number{if(typeof x!=="number"||!Number.isSafeInteger(x)||x<0||x>1000000000000)throw Error("invalid_input");return x;}
export function parseAgentGrant(value:unknown){
 const o=record(value,["agent_name","action_code","category","max_amount_minor","currency","authority_reference"]);
 if(typeof o.category!=="string"||!categories.includes(o.category as typeof categories[number]))throw Error("invalid_input");
 return {agent_name:bounded(o.agent_name,100),action_code:matching(o.action_code,actionCode),category:o.category,max_amount_minor:amount(o.max_amount_minor),currency:matching(o.currency,currency),authority_reference:bounded(o.authority_reference,500)};
}
export function parseAgentAction(value:unknown){
 const o=record(value,["decision_id","action_code","amount_minor","currency","external_reference","action_digest"]);
 return {decision_id:matching(o.decision_id,DECISION_ID),action:{action_code:matching(o.action_code,actionCode),amount_minor:amount(o.amount_minor),currency:matching(o.currency,currency),external_reference:bounded(o.external_reference,500),action_digest:matching(o.action_digest,digest)}};
}
