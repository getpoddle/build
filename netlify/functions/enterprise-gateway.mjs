const routes = Object.freeze({
  "decisions": "GET, POST",
  "authorizations": "GET, POST",
  "action-verifications": "POST",
  "execution-permits": "POST",
  "execution-outcomes": "GET, POST",
  "war-room": "POST",
  "quick-analysis": "POST",
  "decision-trail": "GET",
  "decision-replay": "GET",
  "decision-ledger": "GET",
  "decision-map": "GET",
  "decision-ownership": "GET",
  "decision-assurance": "GET",
  "decision-exposure": "GET",
  "delegation-of-authority": "GET",
  "evidence-identification": "GET",
  "evidence-verification": "GET, POST",
  "outcome-intelligence": "GET, POST",
  "access": "GET",
  "pattern-intelligence": "GET",
  "governance-reporting": "GET",
  "session": "GET"
});
const upstream = "https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/";
const json = (status, error, id, extra = {}) => new Response(JSON.stringify({error,request_id:id}), {status,headers:{"content-type":"application/json","cache-control":"no-store","x-request-id":id,...extra}});
// The in-app playground runs on the main Poddle origin, while the
// static developer portal is served on the API hostname. No wildcard,
// credentialed CORS or browser access for unrelated origins.
const browserOrigins = new Set(["https://poddleme.com", "https://api.poddleme.com"]);
const browserHeaders = new Set(["authorization", "content-type", "idempotency-key"]);
const corsResponse = (response, origin) => {
 const headers = new Headers(response.headers);
 headers.set("vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
 if (origin && browserOrigins.has(origin)) {
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-expose-headers", "Retry-After, X-Request-Id");
 }
 return new Response(response.body, {status: response.status, headers});
};
export function makeGateway(fetcher = fetch) {
 async function handle(request) {
  const id = crypto.randomUUID();
  const url = new URL(request.url);
  const match = /^\/v1\/([a-z-]+)$/.exec(url.pathname);
  const route = match?.[1];
  if (!route || !Object.hasOwn(routes,route)) return json(404,"not_found",id);
  const origin = request.headers.get("origin");
  if (origin && !browserOrigins.has(origin)) return json(403,"origin_not_allowed",id);
  if (request.method === "OPTIONS") {
   const method = request.headers.get("access-control-request-method");
   const requested = (request.headers.get("access-control-request-headers") || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
   if (!origin || !method || !routes[route].split(", ").includes(method) ||
       requested.some(header => !browserHeaders.has(header))) {
    return json(403,"preflight_not_allowed",id);
   }
   return new Response(null,{status:204,headers:{
    "cache-control":"no-store",
    "access-control-allow-methods":routes[route],
    "access-control-allow-headers":"Authorization, Content-Type, Idempotency-Key"
   }});
  }
  if (!routes[route].split(", ").includes(request.method)) return json(405,"method_not_allowed",id,{allow:routes[route]});
  const auth = request.headers.get("authorization");
  if (!auth || !/^Bearer pdl_live_[0-9a-f]{64}$/.test(auth)) return json(401,"unauthorized",id);
  const headers = new Headers({authorization:auth,accept:"application/json","x-request-id":id});
  const key = request.headers.get("idempotency-key");
  if(key) headers.set("idempotency-key",key);
  let body;
  try {
   if(request.method==="POST") {
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"")) return json(415,"unsupported_media_type",id);
    const limit=route==="authorizations"||route==="evidence-verification"||route==="action-verifications"||route==="execution-permits"||route==="execution-outcomes"?8192:route==="quick-analysis"||route==="outcome-intelligence"?32768:65536;
    const reader=request.body?.getReader();
    if(!reader) return json(400,"invalid_input",id);
    const chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return json(413,"payload_too_large",id);}chunks.push(value);}
    body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}
    headers.set("content-type","application/json");
   }
   const response=await fetcher(upstream+"enterprise-api-"+route+url.search,{method:request.method,headers,body,redirect:"error",signal:AbortSignal.timeout(route==="war-room"||route==="quick-analysis"?55000:30000)});
   const type=response.headers.get("content-type")||"";
   if(!/^application\/json(?:\s*;|$)/i.test(type))return json(502,"upstream_unavailable",id);
   const out=new Headers({"content-type":"application/json","cache-control":"no-store","x-request-id":id,"x-content-type-options":"nosniff"});
   const retry=response.headers.get("retry-after");if(retry)out.set("retry-after",retry);
   return new Response(response.body,{status:response.status,headers:out});
  } catch {return json(503,"upstream_unavailable",id);}
 }
 return async function gateway(request) {
  return corsResponse(await handle(request), request.headers.get("origin"));
 };
}
export default makeGateway();
