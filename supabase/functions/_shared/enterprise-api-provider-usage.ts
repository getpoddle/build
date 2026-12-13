export function providerUsage(body:Record<string,unknown>){
 const usage=(body.usage??{}) as Record<string,unknown>;
 const tokens=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
 return {provider:body.provider==="anthropic"?"anthropic":"openai",model:typeof body.model==="string"?body.model:"unknown",input_tokens:tokens(usage.prompt_tokens),output_tokens:tokens(usage.completion_tokens)};
}
