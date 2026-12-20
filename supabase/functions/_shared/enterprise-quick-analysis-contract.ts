import {runtimeOverrideAllows} from "./enterprise-api-release.ts";
export function linkedQuickEnabled(get:(key:string)=>string|undefined):boolean{
 return get("ENTERPRISE_LINKED_QUICK_ANALYSIS_ENABLED")==="true"&&get("ENTERPRISE_DECISION_REGISTRATION_ENABLED")==="true"&&runtimeOverrideAllows(get("ENTERPRISE_DECISION_LEDGER_API_ENABLED"))&&runtimeOverrideAllows(get("ENTERPRISE_QUICK_ANALYSIS_API_ENABLED"));
}
export function linkedQuickWorkerEnabled(get:(key:string)=>string|undefined):boolean{
 return linkedQuickEnabled(get)&&get("ENTERPRISE_QUICK_ANALYSIS_WORKER_ENABLED")==="true";
}
export function parseLinkedQuickInput(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>k!=="question"&&k!=="context")||typeof v.question!=="string"||!v.question.trim()||v.question.length>200||typeof v.context!=="string"||!v.context.trim()||v.context.length>12000)throw Error("invalid_input");
 return {question:v.question,context:v.context};
}
