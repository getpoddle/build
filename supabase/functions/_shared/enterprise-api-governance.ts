import { runtimeOverrideAllows } from "./enterprise-api-release.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const headers = {"Content-Type":"application/json","Cache-Control":"no-store"};
const reply = (status:number,body:unknown) => new Response(JSON.stringify(body),{status,headers});
export async function handleGovernance(product:string,req:Request) {
  if(req.method !== "GET") return reply(405,{error:"method_not_allowed"});
  const token = req.headers.get("authorization")?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/)?.[1];
  if(!token) return reply(401,{error:"unauthorized"});
  const params = new URL(req.url).searchParams;
  const decision = params.get("decision_id");
  const offset = Number(params.get("offset") ?? "0"), limit = Number(params.get("limit") ?? "100");
  if(!Number.isInteger(offset)||offset<0||offset>100000||!Number.isInteger(limit)||limit<1||limit>100) return reply(400,{error:"invalid_pagination"});
  if(decision !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decision))
    return reply(400,{error:"invalid_input"});
  if(!runtimeOverrideAllows(Deno.env.get(`ENTERPRISE_${product.toUpperCase()}_API_ENABLED`)))
    return reply(503,{error:"unavailable"});
  try {
    const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
    const digest = Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
    const client = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
    // RPC must atomically authorize, meter and read only tenant-owned records.
    const {data,error} = await (decision !== null ? client.rpc("enterprise_api_read_governance",{p_digest:digest,p_decision:decision,p_product:product,p_offset:offset,p_limit:limit}) : client.rpc("enterprise_api_list_decisions",{p_digest:digest,p_product:product,p_offset:offset,p_limit:limit}));
    if(error) return reply(503,{error:"unavailable"});
    if(!data) return reply(404,{error:"decision_not_found"});
    if(data.status==="quota_exceeded" || data.status==="rate_limited") return reply(429,{error:data.status});
    if(data.status==="unauthorized") return reply(404,{error:"decision_not_found"});
    if(data.status!=="ok") return reply(503,{error:"unavailable"});
    return reply(200,data);
  } catch { return reply(503,{error:"unavailable"}); }
}
export function serveGovernance(product:string){Deno.serve(req=>handleGovernance(product,req));}
