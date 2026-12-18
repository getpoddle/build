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

export function parseDecisionSubmission(value:unknown):{input:DecisionInput;workflow:"register"|"analysis"}{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("invalid_input");
 const {workflow,...fields}=value as Record<string,unknown>;
 if(workflow!==undefined&&workflow!=="analysis"&&workflow!=="register")throw Error("invalid_workflow");
 return {input:parseDecisionInput(fields),workflow:workflow==="analysis"?"analysis":"register"};
}
