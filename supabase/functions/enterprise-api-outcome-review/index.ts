// Human app sessions only; API credentials never act as a human reviewer.
import {createClient} from "npm:@supabase/supabase-js@2";
import {outcomeReviewEnabled,parseOutcomeReview} from "../_shared/enterprise-outcome-review-contract.ts";
Deno.serve(async req=>{
 const origin=req.headers.get("origin"),allowed=(Deno.env.get("ENTERPRISE_API_ADMIN_ORIGINS")||"https://poddleme.com,https://www.poddleme.com").split(",").map(x=>x.trim());
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",...(origin&&allowed.includes(origin)?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"}:{})};
 const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify({...body,execution_allowed:false}),{status,headers});
 if(origin&&!allowed.includes(origin))return reply(403,{error:"forbidden"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 if(!outcomeReviewEnabled(k=>Deno.env.get(k)))return reply(503,{error:"review_unavailable"});
 try{
 const authorization=req.headers.get("authorization");
 if(!authorization?.startsWith("Bearer ")||authorization.startsWith("Bearer pdl_live_"))return reply(401,{error:"unauthorized"});
 const userClient=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{auth:{persistSession:false},global:{headers:{Authorization:authorization}}});
 const {data:{user},error}=await userClient.auth.getUser();
 if(error||!user||user.is_anonymous===true)return reply(401,{error:"unauthorized"});
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"unsupported_media_type"});
 const reader=req.body?.getReader();if(!reader)return reply(400,{error:"invalid_input"});
 const decoder=new TextDecoder("utf-8",{fatal:true});let raw="",size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>12288){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return reply(400,{error:"invalid_input"});}
 let i;try{i=parseOutcomeReview(JSON.parse(raw));}catch{return reply(400,{error:"invalid_input"});}
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const result=i.action==="list"?await client.rpc("enterprise_api_list_outcome_reviews",{p_actor:user.id,p_organization:i.organization_id}):await client.rpc("enterprise_api_record_outcome_review",{p_actor:user.id,p_permit:i.permit_id,p_review_digest:i.review_digest,p_selected_receipt:i.selected_receipt_id,p_rationale:i.rationale,p_evidence_reference:i.evidence_reference});
 if(result.error)return reply(503,{error:"review_unavailable"});
 const d=result.data;if(!d)return reply(404,{error:"review_not_found"});
 if(d.execution_allowed!==false)return reply(503,{error:"review_unavailable"});
 if(d.status==="invalid_input")return reply(400,{error:"invalid_input"});
 if(["duplicate","stale","blocked"].includes(d.status))return reply(409,{error:d.status});
 if(i.action==="list"&&d.status==="ok"&&Array.isArray(d.reviews))return reply(200,d);
 if(i.action==="record"&&d.status==="recorded"&&d.human_resolution?.execution_allowed===false)return reply(201,d);
 return reply(503,{error:"review_unavailable"});
 }catch{return reply(503,{error:"review_unavailable"});}
});
