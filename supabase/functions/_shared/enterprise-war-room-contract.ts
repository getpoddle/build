export type WarRoomInput={question:string;context?:string};
export function parseWarRoomInput(value:unknown):WarRoomInput {
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid input");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>k!=="question"&&k!=="context"))throw new Error("Unknown field");
 if(typeof v.question!=="string"||!v.question.trim()||v.question.length>4000)throw new Error("Invalid question");
 if(v.context!==undefined&&(typeof v.context!=="string"||v.context.length>12000))throw new Error("Invalid context");
 return {question:v.question.trim(),context:typeof v.context==="string"?v.context.trim():undefined};
}
