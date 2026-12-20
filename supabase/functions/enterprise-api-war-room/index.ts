import { executeWarRoom } from "../_shared/enterprise-war-room-execution.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { reserveEnterpriseRequest } from "../_shared/enterprise-api-gateway.ts";
import { parseWarRoomInput } from "../_shared/enterprise-war-room-contract.ts";
const headers={"Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async(req)=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 if(Deno.env.get("ENTERPRISE_WAR_ROOM_API_ENABLED")!=="true")return reply(503,{error:"unavailable"});
 let input;
 try{
  if(!req.body)return reply(400,{error:"invalid_input"});
  const reader=req.body.getReader();const decoder=new TextDecoder();let size=0;let raw="";
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return reply(413,{error:"payload_too_large"});}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();input=parseWarRoomInput(JSON.parse(raw));
 }catch{return reply(400,{error:"invalid_input"});}
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 let account:string|undefined;let session:string|undefined;
 try{
  const asyncMode=Deno.env.get("ENTERPRISE_WAR_ROOM_ASYNC_ENABLED")==="true";
  if(input.decision_id&&!asyncMode)return reply(503,{error:"linked_analysis_unavailable"});
  const reservation=await reserveEnterpriseRequest(client,req,"war_room",true,asyncMode?input:undefined);
  if(reservation.status!=="accepted"||!("account_id" in reservation)||!reservation.account_id)return reply(reservation.http,{error:reservation.status});
  account=reservation.account_id;
  if(!("session_id" in reservation)||!reservation.session_id)return reply(503,{error:"session_unavailable"});
  session=reservation.session_id;
  if(asyncMode)return new Response(JSON.stringify({session_id:session,status:"running",...(input.decision_id?{decision_id:input.decision_id}:{})}),{status:202,headers:{...headers,"Retry-After":"5"}});
  const result=await executeWarRoom(client,account,req.headers.get("idempotency-key")!,input);
  const {error:saveError}=await client.from("enterprise_api_war_room_sessions").update({status:"completed",result,completed_at:new Date().toISOString()}).eq("id",session).eq("account_id",account).eq("status","running").select("id").single();
  if(saveError)throw new Error("storage_failure");
  return reply(200,{session_id:session,...result});
 }catch{
  if(session&&account)await client.from("enterprise_api_war_room_sessions").update({status:"failed",completed_at:new Date().toISOString()}).eq("id",session).eq("account_id",account).eq("status","running");
  return reply(503,{error:"execution_failed",...(session?{session_id:session}:{})});
 }
});
