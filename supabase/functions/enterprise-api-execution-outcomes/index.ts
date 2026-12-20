import {createClient} from "npm:@supabase/supabase-js@2";
import {DECISION_ID} from "../_shared/enterprise-decision-contract.ts";
import {runtimeOverrideAllows} from "../_shared/enterprise-api-release.ts";
import {executionOutcomesEnabled,parseExecutionOutcome,verifyExecutionOutcome} from "../_shared/enterprise-execution-outcome-contract.ts";
const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify({...body,execution_allowed:false}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
 if(req.method!=="GET"&&req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const key=req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
 if(!key)return reply(401,{error:"unauthorized"});
 if(!executionOutcomesEnabled(k=>Deno.env.get(k)))return reply(503,{error:"unavailable"});
 try{
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key))),b=>b.toString(16).padStart(2,"0")).join("");
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const p=new URL(req.url).searchParams;
 if(req.method==="GET"){
  if(!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_OUTCOME_INTELLIGENCE_API_ENABLED")))return reply(503,{error:"unavailable"});
  if([...p.keys()].some(k=>!["decision_id","offset","limit"].includes(k)||p.getAll(k).length!==1))return reply(400,{error:"invalid_input"});
  const decision=p.get("decision_id"),off=p.get("offset")??"0",lim=p.get("limit")??"5";
  if(!decision||!DECISION_ID.test(decision)||!/^\d+$/.test(off)||!/^\d+$/.test(lim)||Number(off)>100000||Number(lim)<1||Number(lim)>25)return reply(400,{error:"invalid_input"});
  const r=await client.rpc("enterprise_api_read_execution_outcomes",{p_digest:digest,p_decision:decision,p_offset:Number(off),p_limit:Number(lim)});
  if(r.error)return reply(503,{error:"unavailable"});
  if(!r.data)return reply(404,{error:"decision_not_found"});
  if(r.data.status==="ok"&&r.data.execution_allowed===false)return reply(200,r.data);
  if(["quota_exceeded","rate_limited"].includes(r.data.status))return reply(429,{error:r.data.status});
  return reply(503,{error:"unavailable"});
 }
 const request=req.headers.get("idempotency-key")?.toLowerCase();
 if(!request||!DECISION_ID.test(request)||p.size!==0)return reply(400,{error:"invalid_input"});
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
 const reader=req.body?.getReader();if(!reader)return reply(400,{error:"invalid_input"});
 const decoder=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return reply(400,{error:"invalid_input"});}
 let parsed;try{parsed=parseExecutionOutcome(JSON.parse(raw));}catch{return reply(400,{error:"invalid_input"});}
 const product=parsed.kind==="executor"?"DELEGATION_OF_AUTHORITY":"EVIDENCE_VERIFICATION";
 if(!runtimeOverrideAllows(Deno.env.get("ENTERPRISE_"+product+"_API_ENABLED")))return reply(503,{error:"unavailable"});
 let verifier:string|null=null,publicKey:string|null=null;
 if(parsed.kind==="signed_source"){
  const identity=await client.rpc("enterprise_api_action_verifier_identity",{p_digest:digest});
  if(identity.error)return reply(503,{error:"unavailable"});
  const i=identity.data;if(!i||typeof i.verifier_id!=="string"||typeof i.public_key_hex!=="string")return reply(404,{error:"permit_not_found"});
  if(!await verifyExecutionOutcome(i.public_key_hex,i.verifier_id,request,parsed.input,parsed.signature!))return reply(403,{error:"invalid_signature"});
  verifier=i.verifier_id;publicKey=i.public_key_hex;
 }
 const r=await client.rpc("enterprise_api_record_execution_outcome",{p_digest:digest,p_request:request,p_kind:parsed.kind,p_input:parsed.input,p_verified_verifier:verifier,p_verified_key:publicKey,p_signature:parsed.signature});
 if(r.error)return reply(503,{error:"unavailable"});
 const d=r.data;if(!d)return reply(404,{error:"permit_not_found"});
 if(d.status==="recorded"&&d.execution_allowed===false&&d.verification_level==="registered_assertions_only"&&d.permit_id===parsed.input.permit_id&&d.request_id===request)return reply(201,d);
 const status=({invalid_input:400,not_consumed:409,binding_mismatch:409,duplicate:409,capacity_unavailable:429,quota_exceeded:429,rate_limited:429} as Record<string,number>)[d.status]||503;
 return reply(status,{error:status===503?"unavailable":d.status});
 }catch{return reply(503,{error:"unavailable"});}
});
