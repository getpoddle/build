import { createClient } from "npm:@supabase/supabase-js@2";
const headers = {"Content-Type":"application/json","Cache-Control":"no-store"};
const reply = (status:number,body:unknown) => new Response(JSON.stringify(body),{status,headers});
Deno.serve(async req => {
  if(req.method !== "GET") return reply(405,{error:"method_not_allowed"});
  const token = req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
  if(!token) return reply(401,{error:"unauthorized"});
  const decision = new URL(req.url).searchParams.get("decision_id");
  if(!decision || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decision))
    return reply(400,{error:"invalid_input"});
  if(Deno.env.get("ENTERPRISE_DECISION_TRAIL_API_ENABLED") !== "true")
    return reply(503,{error:"unavailable"});
  try {
    const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
    const digest = Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
    const client = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
    // RPC must atomically authorize, meter and read only tenant-owned records.
    const {data,error} = await client.rpc("enterprise_api_read_decision_trail",{p_digest:digest,p_decision:decision});
    if(error) return reply(503,{error:"unavailable"});
    if(!data) return reply(404,{error:"decision_not_found"});
    if(data.status==="quota_exceeded" || data.status==="rate_limited") return reply(429,{error:data.status});
    if(data.status==="unauthorized") return reply(404,{error:"decision_not_found"});
    if(data.status!=="ok") return reply(503,{error:"unavailable"});
    return reply(200,data);
  } catch { return reply(503,{error:"unavailable"}); }
});
