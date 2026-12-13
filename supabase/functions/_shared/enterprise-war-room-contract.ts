export type WarRoomInput={question:string;context?:string};
export function parseWarRoomInput(value:unknown):WarRoomInput {
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid input");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>k!=="question"&&k!=="context"))throw new Error("Unknown field");
 if(typeof v.question!=="string"||!v.question.trim()||v.question.length>4000)throw new Error("Invalid question");
 if(v.context!==undefined&&(typeof v.context!=="string"||v.context.length>12000))throw new Error("Invalid context");
 return {question:v.question.trim(),context:typeof v.context==="string"?v.context.trim():undefined};
}

export function parseWarRoomSynthesis(content:unknown){
 if(typeof content!=="string")throw Error("invalid_synthesis");
 const raw=content.trim();
 const fenced=raw.match(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i);
 const p=JSON.parse(fenced?fenced[1]:raw);
 if(!p||typeof p.executive_summary!=="string"||!p.executive_summary.trim()||typeof p.recommendation!=="string"||!p.recommendation.trim()||["consensus","conflicts","blind_spots","actions"].some(k=>!Array.isArray(p[k])||p[k].some((x:unknown)=>typeof x!=="string")))throw Error("invalid_synthesis");
 return {executive_summary:p.executive_summary,recommendation:p.recommendation,consensus:p.consensus,conflicts:p.conflicts,blind_spots:p.blind_spots,actions:p.actions};
}
