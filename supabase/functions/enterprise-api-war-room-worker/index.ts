import { createClient } from "npm:@supabase/supabase-js@2";
import { executeWarRoom } from "../_shared/enterprise-war-room-execution.ts";
import { parseWarRoomInput } from "../_shared/enterprise-war-room-contract.ts";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function equalSecret(a:string,b:string){
 const enc=new TextEncoder();
 const x=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(a)));
 const y=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(b)));
 let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const secret=Deno.env.get("ENTERPRISE_WAR_ROOM_WORKER_SECRET");
 if(!secret||secret.length<32||!await equalSecret(req.headers.get("authorization")||"","Bearer "+secret))return reply(401,{error:"unauthorized"});
 if(Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")!=="true"||Deno.env.get("ENTERPRISE_WAR_ROOM_WORKER_ENABLED")!=="true")return reply(503,{error:"unavailable"});
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const {data,error}=await client.rpc("enterprise_api_claim_war_room_job");
 if(error)return reply(503,{error:"claim_failed"});
 const job=data?.[0];if(!job)return reply(200,{status:"idle"});
 let result=null;
 try{result=await executeWarRoom(client,job.account_id,job.request_id,parseWarRoomInput(job.input));}catch{/* Never automatically retry a potentially billed provider request. */}
 const {data:finished,error:finishError}=await client.rpc("enterprise_api_finish_war_room_job",{p_session:job.session_id,p_claim:job.claim_token,p_result:result});
 if(finishError||finished!==true)return reply(503,{error:"completion_unconfirmed"});
 return reply(200,{status:result?"completed":"failed"});
});
