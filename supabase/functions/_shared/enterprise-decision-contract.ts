export const DECISION_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const categories=["strategic","operational","people","financial","product","other"] as const;
export type DecisionInput={title:string;description:string;category?:typeof categories[number];source_system?:string;external_reference?:string};
export function parseDecisionInput(value:unknown):DecisionInput{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>!["title","description","category","source_system","external_reference"].includes(k)))throw Error("invalid_input");
 function field(key:string,max:number,required=false):string|undefined{
  const x=v[key];if(x===undefined&&!required)return undefined;
  if(typeof x!=="string"||!x.trim()||x.trim().length>max)throw Error("invalid_input");
  return x.trim();
 }
 const title=field("title",200,true)!,description=field("description",12000,true)!;
 const category=field("category",40);
 if(category!==undefined&&!categories.includes(category as typeof categories[number]))throw Error("invalid_input");
 const source=field("source_system",200),ref=field("external_reference",500);
 return {title,description,...(category?{category:category as typeof categories[number]}:{}),...(source?{source_system:source}:{}),...(ref?{external_reference:ref}:{})};
}

export type SubmittedEvidence={statement:string;source_reference?:string};
export function parseDecisionSubmission(value:unknown):{input:DecisionInput;workflow:"register"|"analysis"|"governance"|"unified"|"quick";evidence:SubmittedEvidence[]}{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const {workflow,evidence,...fields}=value as Record<string,unknown>;
 if(workflow!==undefined&&workflow!=="analysis"&&workflow!=="register"&&workflow!=="governance"&&workflow!=="unified"&&workflow!=="quick")throw Error("invalid_workflow");
 if(evidence!==undefined&&workflow!=="governance"&&workflow!=="unified")throw Error("invalid_evidence");
 if(evidence!==undefined&&(!Array.isArray(evidence)||evidence.length>5))throw Error("invalid_evidence");
 const claims=(evidence as unknown[]|undefined??[]).map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))throw Error("invalid_evidence");
  const e=item as Record<string,unknown>;
  if(Object.keys(e).some(key=>key!=="statement"&&key!=="source_reference")||typeof e.statement!=="string"||!e.statement.trim()||e.statement.trim().length>2000)throw Error("invalid_evidence");
  if(e.source_reference!==undefined&&(typeof e.source_reference!=="string"||!e.source_reference.trim()||e.source_reference.trim().length>500))throw Error("invalid_evidence");
  return {statement:e.statement.trim(),...(typeof e.source_reference==="string"?{source_reference:e.source_reference.trim()}:{})};
 });
 return {input:parseDecisionInput(fields),workflow:workflow==="analysis"||workflow==="governance"||workflow==="unified"||workflow==="quick"?workflow:"register",evidence:claims};
}

export const bundleSections=["analysis","decision_trail","decision_replay","decision_map","decision_ownership","decision_assurance","decision_exposure","delegation_of_authority","evidence_identification","evidence_verification","outcome_intelligence","reported_outcomes","pattern_intelligence","governance_report"] as const;
export type BundleSection=typeof bundleSections[number];
export function parseBundleQuery(p:URLSearchParams):{decision:string|null;request:string|null;sections:BundleSection[];offset:number;limit:number}{
 const allowed=["decision_id","request_id","include","offset","limit"];
 if([...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1))throw Error("invalid_input");
 const decision=p.get("decision_id"),request=p.get("request_id"),raw=p.get("include");
 if((decision===null)===(request===null)||!DECISION_ID.test((decision??request)!)||!raw)throw Error("invalid_input");
 const sections=raw.split(",");
 if(sections.length>6||new Set(sections).size!==sections.length||sections.some(s=>!bundleSections.includes(s as BundleSection)))throw Error("invalid_input");
 const numeric=(key:string,fallback:string,min:number,max:number)=>{const v=p.get(key)??fallback;if(!/^[0-9]+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)throw Error("invalid_pagination");return Number(v);};
 return {decision,request,sections:sections as BundleSection[],offset:numeric("offset","0",0,100000),limit:numeric("limit","10",1,25)};
}

export function parseAutomaticQuery(p:URLSearchParams):{decision:string|null;request:string|null;offset:number;limit:number}{
 const allowed=["decision_id","request_id","view","offset","limit"];
 if(p.get("view")!=="unified"||[...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1))throw Error("invalid_input");
 const decision=p.get("decision_id"),request=p.get("request_id");
 if((decision===null)===(request===null)||!DECISION_ID.test((decision??request)!))throw Error("invalid_input");
 const numeric=(key:string,fallback:string,min:number,max:number)=>{const v=p.get(key)??fallback;if(!/^[0-9]+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)throw Error("invalid_pagination");return Number(v);};
 return {decision,request,offset:numeric("offset","0",0,100000),limit:numeric("limit","5",1,25)};
}
export function automaticResponseEnabled(get:(key:string)=>string|undefined):boolean{
 return get("ENTERPRISE_DECISION_AUTOMATIC_RESPONSE_ENABLED")==="true"&&get("ENTERPRISE_DECISION_BUNDLE_ENABLED")==="true";
}
