import { executeWarRoom } from "./enterprise-war-room-execution.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
const valid=JSON.stringify({executive_summary:"Summary",recommendation:"Pilot",consensus:[],conflicts:[],blind_spots:[],actions:[]});
function assert(v:unknown){if(!v)throw Error("Assertion failed");}
function fixture(mode:string){
 const slots:string[]=[];let calls=0;
 const client={from:()=>({insert:(row:{call_slot:string})=>{slots.push(row.call_slot);return Promise.resolve({error:null});}})} as unknown as SupabaseClient;
 const fetcher=async (_url:string,init:RequestInit)=>{
  calls++;const synth=Boolean(JSON.parse(String(init.body)).response_format);
  if(synth&&mode==="http")return new Response("{}",{status:503});
  const content=synth?(mode==="malformed"?"not JSON":valid):((mode==="empty"||(mode==="retry"&&calls===1))?"":"Analysis");
  return new Response(JSON.stringify({choices:[{message:{content}}],model:"mock",provider:"openai",usage:{prompt_tokens:10,completion_tokens:10}}));
 };
 return {slots,get calls(){return calls;},run:()=>executeWarRoom(client,"account","request",{question:"Synthetic test"},fetcher)};
}
Deno.test("seven agents and synthesis complete",async()=>{const f=fixture("ok");const r=await f.run();assert(r.agents.length===7&&r.synthesis.recommendation==="Pilot"&&f.calls===8&&new Set(f.slots).size===8);});
for(const [mode,expected,calls] of [["empty","incomplete_analysis",9],["http","synthesis_failed",8],["malformed","",8]] as const){
 Deno.test("reject "+mode,async()=>{const f=fixture(mode);let error:unknown;try{await f.run();}catch(e){error=e;}assert(error instanceof Error&&error.message.includes(expected)&&f.calls===calls);if(mode==="empty")assert(f.slots.filter(s=>s.endsWith("_retry")).length===2);});
}

Deno.test("one empty agent is retried once and both billed calls are recorded",async()=>{const f=fixture("retry");const r=await f.run();assert(r.agents.length===7&&f.calls===9&&new Set(f.slots).size===9&&f.slots.filter(s=>s.endsWith("_retry")).length===1);});
