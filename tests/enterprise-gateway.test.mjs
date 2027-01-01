import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {makeGateway} from "../netlify/functions/enterprise-gateway.mjs";
const auth="Bearer pdl_live_"+"a".repeat(64);
const request=(path,init={})=>new Request("https://api.poddleme.com"+path,init);
test("reject unknown routes and wrong methods without forwarding",async()=>{
 const gateway=makeGateway(()=>{throw Error("unexpected upstream");});
 assert.equal((await gateway(request("/v1/admin"))).status,404);
 assert.equal((await gateway(request("/v1/war-room"))).status,405);
 assert.equal((await gateway(request("/v1/decision-ledger"))).status,401);
});
test("forward only allowed headers and fixed Frankfurt destination",async()=>{
 const gateway=makeGateway(async(url,init)=>{
 assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-decision-ledger?decision_id=test");
 assert.equal(init.headers.get("authorization"),auth);
 assert.equal(init.headers.get("cookie"),null);
 assert.equal(init.redirect,"error");
 return new Response('{"status":"ok"}',{headers:{"content-type":"application/json","set-cookie":"secret"}});
 });
 const r=await gateway(request("/v1/decision-ledger?decision_id=test",{headers:{authorization:auth,cookie:"secret"}}));
 assert.equal(r.status,200);assert.equal(r.headers.get("set-cookie"),null);assert.equal(r.headers.get("cache-control"),"no-store");
});
test("preserve upstream rate limit",async()=>{
 const gateway=makeGateway(async()=>new Response('{"error":"quota"}',{status:429,headers:{"content-type":"application/json","retry-after":"30"}}));
 const r=await gateway(request("/v1/decision-ledger",{headers:{authorization:auth}}));
 assert.equal(r.status,429);assert.equal(r.headers.get("retry-after"),"30");
});
test("reject oversized AI requests",async()=>{
 const gateway=makeGateway(()=>{throw Error("unexpected upstream");});
 const r=await gateway(request("/v1/quick-analysis",{method:"POST",headers:{authorization:auth,"content-type":"application/json"},body:"x".repeat(32769)}));
 assert.equal(r.status,413);
});
test("preserve idempotency key and request body",async()=>{
 const gateway=makeGateway(async(url,init)=>{
 assert.equal(init.headers.get("idempotency-key"),"test-key");
 assert.equal(new TextDecoder().decode(init.body),'{"question":"test"}');
 return new Response('{}',{headers:{"content-type":"application/json"}});
 });
 assert.equal((await gateway(request("/v1/quick-analysis",{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":"test-key"},body:'{"question":"test"}'}))).status,200);
});
test("sanitize non-JSON and network failures",async()=>{
 const req=()=>request("/v1/decision-ledger",{headers:{authorization:auth}});
 assert.equal((await makeGateway(async()=>new Response("<html>error</html>"))(req())).status,502);
 assert.equal((await makeGateway(async()=>{throw Error("private");})(req())).status,503);
});

test("API-only decision create and retrieve routes use fixed destination and no user session",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.equal(init.headers.get("authorization"),auth);assert.equal(init.headers.get("cookie"),null);
  if(init.method==="POST"){assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-decisions");assert.equal(init.headers.get("idempotency-key"),"request-id");assert.equal(new TextDecoder().decode(init.body),'{"title":"Test","description":"Example"}');}
  else {assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-decisions?decision_id=test");}
  return new Response('{"status":"ok"}',{status:init.method==="POST"?201:200,headers:{"content-type":"application/json"}});
 });
 assert.equal((await gateway(request("/v1/decisions",{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":"request-id"},body:'{"title":"Test","description":"Example"}'}))).status,201);
 assert.equal((await gateway(request("/v1/decisions?decision_id=test",{headers:{authorization:auth}}))).status,200);
 assert.equal((await gateway(request("/v1/decisions",{method:"DELETE",headers:{authorization:auth}}))).status,405);
});

test("customer access and outcome reporting remain Frankfurt-only and authenticated",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.equal(init.headers.get("authorization"),auth);
  if(init.method==="POST"){assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-outcome-intelligence");assert.equal(init.headers.get("idempotency-key"),"report-id");}
  else assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-access");
  return new Response('{"status":"ok"}',{headers:{"content-type":"application/json"}});
 });
 assert.equal((await gateway(request("/v1/access",{headers:{authorization:auth}}))).status,200);
 assert.equal((await gateway(request("/v1/access"))).status,401);
 assert.equal((await gateway(request("/v1/outcome-intelligence",{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":"report-id"},body:'{"observation":"Test"}'}))).status,200);
});

test("agent authorization requests preserve idempotency and use Frankfurt gateway",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.equal(init.headers.get("authorization"),auth);
  assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-authorizations"+(init.method==="GET"?"?request_id=test":""));
  if(init.method==="POST")assert.equal(init.headers.get("idempotency-key"),"test");
  return new Response('{"status":"review_required","execution_allowed":false}',{headers:{"content-type":"application/json"}});
 });
 assert.equal((await gateway(request("/v1/authorizations?request_id=test",{headers:{authorization:auth}}))).status,200);
 assert.equal((await gateway(request("/v1/authorizations",{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":"test"},body:"{}"}))).status,200);
 assert.equal((await gateway(request("/v1/authorizations",{method:"POST",headers:{authorization:auth,"content-type":"application/json"},body:"x".repeat(8193)}))).status,413);
 assert.equal((await gateway(request("/v1/authorizations"))).status,401);
});

test("evidence review routes are authenticated, bounded, and Frankfurt-only",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-evidence-verification?decision_id=test&claim_id=test");
  assert.equal(init.headers.get("authorization"),auth);
  if(init.method==="POST")assert.equal(init.headers.get("idempotency-key"),"review-id");
  return new Response('{"status":"recorded","authorization_status":"not_evaluated"}',{status:201,headers:{"content-type":"application/json"}});
 });
 const path="/v1/evidence-verification?decision_id=test&claim_id=test";
 assert.equal((await gateway(request(path,{headers:{authorization:auth}}))).status,201);
 assert.equal((await gateway(request(path,{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":"review-id"},body:"{}"}))).status,201);
 assert.equal((await gateway(request(path,{method:"POST",headers:{authorization:auth,"content-type":"application/json"},body:"x".repeat(8193)}))).status,413);
 assert.equal((await gateway(request(path))).status,401);
});

test("opt-in policy bindings keep the authenticated Frankfurt route and recovery query",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  const tail=init.method==="POST"?"?view=policy":"?view=policy&request_id=test";
  assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-authorizations"+tail);
  assert.equal(init.headers.get("authorization"),auth);
  if(init.method==="POST")assert.equal(init.headers.get("idempotency-key"),"binding");
  return new Response('{"status":"review_required","execution_allowed":false,"policy_binding":{"execution_allowed":false}}',{headers:{"content-type":"application/json"}});
 });
 assert.equal((await gateway(request("/v1/authorizations?view=policy",{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":"binding"},body:"{}"}))).status,200);
 assert.equal((await gateway(request("/v1/authorizations?view=policy&request_id=test",{headers:{authorization:auth}}))).status,200);
 assert.equal((await gateway(request("/v1/authorizations?view=policy"))).status,401);
});

test("signed action verification route is POST-only, bounded and Frankfurt-only",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-action-verifications");
  assert.equal(init.headers.get("authorization"),auth);
  assert.equal(init.headers.get("idempotency-key"),"observation-id");
  assert.equal(init.headers.get("cookie"),null);
  return new Response('{"status":"recorded","execution_allowed":false}',{status:201,headers:{"content-type":"application/json"}});
 });
 const path="/v1/action-verifications",headers={authorization:auth,"content-type":"application/json","idempotency-key":"observation-id"};
 assert.equal((await gateway(request(path,{method:"POST",headers,body:"{}"}))).status,201);
 assert.equal((await gateway(request(path,{method:"POST",headers,body:"x".repeat(8193)}))).status,413);
 assert.equal((await gateway(request(path,{method:"POST",body:"{}"}))).status,401);
 assert.equal((await gateway(request(path,{headers}))).status,405);
});

test("execution permit operations are server-only POST, bounded and Frankfurt-only",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.equal(url,"https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-api-execution-permits");
  assert.equal(init.headers.get("authorization"),auth);
  assert.equal(init.headers.get("idempotency-key"),"permit-id");
  assert.equal(init.headers.get("cookie"),null);
  return new Response('{"status":"issued","execution_allowed":false}',{status:201,headers:{"content-type":"application/json"}});
 });
 const path="/v1/execution-permits",headers={authorization:auth,"content-type":"application/json","idempotency-key":"permit-id"};
 assert.equal((await gateway(request(path,{method:"POST",headers,body:"{}"}))).status,201);
 assert.equal((await gateway(request(path,{method:"POST",headers,body:"x".repeat(8193)}))).status,413);
 assert.equal((await gateway(request(path,{method:"POST",body:"{}"}))).status,401);
 assert.equal((await gateway(request(path,{headers}))).status,405);
});

test("execution outcome reports and reads are authenticated, bounded and Frankfurt-only",async()=>{
 const gateway=makeGateway(async(url,init)=>{
  assert.match(url,/^https:\/\/bggdthmhcanzzuqkztdo\.supabase\.co\/functions\/v1\/enterprise-api-execution-outcomes(?:\?decision_id=example)?$/);
  assert.equal(init.headers.get("authorization"),auth);
  return new Response('{"status":"ok","execution_allowed":false}',{status:200,headers:{"content-type":"application/json"}});
 });
 const path="/v1/execution-outcomes",headers={authorization:auth,"content-type":"application/json","idempotency-key":"outcome-id"};
 assert.equal((await gateway(request(path,{method:"POST",headers,body:"{}"}))).status,200);
 assert.equal((await gateway(request(path+"?decision_id=example",{headers}))).status,200);
 assert.equal((await gateway(request(path,{method:"POST",headers,body:"x".repeat(8193)}))).status,413);
 assert.equal((await gateway(request(path))).status,401);
});

test("approved Poddle origin receives route-specific preflight without upstream or API key",async()=>{
 const gateway=makeGateway(()=>{throw Error("preflight must not forward");});
 const response=await gateway(request("/v1/war-room",{method:"OPTIONS",headers:{
  origin:"https://poddleme.com","access-control-request-method":"POST",
  "access-control-request-headers":"authorization, content-type, idempotency-key"
 }}));
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://poddleme.com");
 assert.equal(response.headers.get("access-control-allow-methods"),"POST");
 assert.match(response.headers.get("access-control-allow-headers"),/Authorization/);
 assert.equal(response.headers.get("access-control-allow-credentials"),null);
 assert.match(response.headers.get("vary"),/Origin/);
 assert.equal((await gateway(request("/v1/war-room",{method:"OPTIONS",headers:{
  origin:"https://poddleme.com","access-control-request-method":"GET"
 }}))).status,403);
 assert.equal((await gateway(request("/v1/war-room",{method:"OPTIONS",headers:{
  origin:"https://poddleme.com","access-control-request-method":"POST",
  "access-control-request-headers":"x-untrusted"
 }}))).status,403);
});
test("cross-origin response preserves authorization checks and exposes retry metadata",async()=>{
 let forwarded=0;
 const gateway=makeGateway(async()=>{forwarded++;return new Response('{"error":"quota"}',{status:429,headers:{"content-type":"application/json","retry-after":"30"}});});
 const rejected=await gateway(request("/v1/access",{headers:{origin:"https://poddleme.com"}}));
 assert.equal(rejected.status,401);
 assert.equal(rejected.headers.get("access-control-allow-origin"),"https://poddleme.com");
 assert.equal(forwarded,0);
 const accepted=await gateway(request("/v1/access",{headers:{origin:"https://poddleme.com",authorization:auth}}));
 assert.equal(accepted.status,429);
 assert.equal(accepted.headers.get("access-control-allow-origin"),"https://poddleme.com");
 assert.match(accepted.headers.get("access-control-expose-headers"),/Retry-After/);
 assert.equal(accepted.headers.get("retry-after"),"30");
 assert.equal(forwarded,1);
});
test("untrusted browser origins are rejected without forwarding",async()=>{
 const gateway=makeGateway(()=>{throw Error("unexpected upstream");});
 for(const origin of ["https://unrelated.example","https://poddleme.com.unrelated.example","null"]){
  const res=await gateway(request("/v1/access",{headers:{origin,authorization:auth}}));
  assert.equal(res.status,403);
  assert.equal(res.headers.get("access-control-allow-origin"),null);
  const preflight=await gateway(request("/v1/access",{method:"OPTIONS",headers:{origin,"access-control-request-method":"GET"}}));
  assert.equal(preflight.status,403);
  assert.equal(preflight.headers.get("access-control-allow-origin"),null);
 }
});

test("API hostname root redirects without replacing the gateway or main SPA fallback",()=>{
 const config=readFileSync(new URL("../netlify.toml",import.meta.url),"utf8");
 const blocks=config.split("[[redirects]]").slice(1).map(block=>({
  from:block.match(/^from\s*=\s*"([^"]+)"/m)?.[1],
  to:block.match(/^to\s*=\s*"([^"]+)"/m)?.[1],
  status:Number(block.match(/^status\s*=\s*(\d+)/m)?.[1]),
  force:/^force\s*=\s*true/m.test(block)
 }));
 const root=blocks.find(b=>b.from==="https://api.poddleme.com/");
 assert.deepEqual(root,{from:"https://api.poddleme.com/",to:"https://api.poddleme.com/developers/",status:302,force:true});
 assert.equal(blocks.some(b=>b.from==="/"),false);
 const api=blocks.findIndex(b=>b.from==="/v1/*");
 const spa=blocks.findIndex(b=>b.from==="/*");
 assert.ok(api>=0&&spa>api);
 assert.equal(blocks[api].to,"/.netlify/functions/enterprise-gateway");
 assert.equal(blocks[api].force,true);
 assert.equal(blocks[spa].to,"/index.html");
});
