import test from "node:test";
import assert from "node:assert/strict";
import {checkEnterpriseApi} from "../scripts/check-enterprise-api-live.mjs";
const key="pdl_live_"+"a".repeat(64);
const requestId="00000000-0000-4000-8000-000000000001";
const all=["analysis","decision_trail","decision_replay","decision_map","decision_ownership","decision_assurance","decision_exposure","delegation_of_authority","evidence_identification","evidence_verification","outcome_intelligence","reported_outcomes","pattern_intelligence","governance_report"];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});
function fixture({accessStatus=200,workflow=false}={}){
 const calls=[], logs=[];
 const fetcher=async(url,options)=>{
  const u=new URL(url);calls.push({u,options});
  assert.equal(u.origin,"https://api.poddleme.com");
  assert.equal(u.href.includes(key),false);
  if(u.pathname==="/")return new Response(null,{status:302,headers:{location:"https://api.poddleme.com/developers/"}});
  if(u.pathname==="/developers/openapi.json")return json({servers:[{url:u.origin}],paths:{"/v1/access":{get:{} },"/v1/decisions":{post:{}}}});
  if(options.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":"https://poddleme.com","access-control-allow-headers":"Authorization, Content-Type, Idempotency-Key","access-control-allow-methods":"GET, POST"}});
  if(u.pathname==="/v1/access")return options.headers?.Authorization?json({status:"ok",capabilities:[],organization_name:"Private org"},accessStatus):json({error:"unauthorized"},401);
  assert.ok(workflow);assert.equal(options.headers.Authorization,"Bearer "+key);
  const id=options.headers["Idempotency-Key"]||u.searchParams.get("request_id");
  if(options.method==="POST")return json({status:"running",response_mode:"automatic",request_id:id,decision_id:"d",execution_allowed:false,authorization_status:"not_evaluated"},202);
  return json({status:"ok",response_mode:"automatic",request_id:id,decision_id:"d",decision:{decision_id:"d"},execution_allowed:false,authorization_status:"not_evaluated",analysis_status:"completed",sections:{analysis:{status:"completed"}},coverage:{included:["analysis"],not_included:all.slice(1)}});
 };
 return {fetcher,log:s=>logs.push(s),calls,logs};
}
test("default smoke checks never send credentials or create decisions",async()=>{
 const f=fixture();assert.equal((await checkEnterpriseApi({...f,key})).length,4);
 assert.equal(f.calls.length,4);assert.ok(f.calls.every(c=>!c.options.headers?.Authorization&&c.options.method!=="POST"));
});
test("authenticated read-only check never logs private payload or creates decisions",async()=>{
 const f=fixture();assert.equal((await checkEnterpriseApi({...f,key,authenticated:true})).length,5);
 assert.equal(f.calls.filter(c=>c.options.headers?.Authorization).length,1);
 assert.ok(f.calls.every(c=>c.options.method!=="POST"));
 assert.equal(f.logs.join(" ").includes("Private org"),false);assert.equal(f.logs.join(" ").includes(key),false);
});
test("test workflow requires explicit confirmation; auth failures prevent submission",async()=>{
 const f=fixture();
 await assert.rejects(checkEnterpriseApi({...f,key,authenticated:true,unifiedTest:true}),/requires/);
 assert.equal(f.calls.length,0);
 const fail=fixture({accessStatus:401});
 await assert.rejects(checkEnterpriseApi({...fail,key,authenticated:true,unifiedTest:true,confirmedTestAccount:true}),/Authenticated access failed/);
 assert.ok(fail.calls.every(c=>c.options.method!=="POST"));
});
test("opt-in submission runs once, then polls without re-creating; recovery is read-only",async()=>{
 const f=fixture({workflow:true});
 await checkEnterpriseApi({...f,key,authenticated:true,unifiedTest:true,confirmedTestAccount:true,sleep:async()=>{}});
 assert.equal(f.calls.filter(c=>c.options.method==="POST").length,1);
 assert.equal(f.calls.filter(c=>c.u.pathname==="/v1/decisions"&&c.options.method==="GET").length,1);
 const r=fixture({workflow:true});
 await checkEnterpriseApi({...r,key,authenticated:true,recover:requestId,sleep:async()=>{}});
 assert.ok(r.calls.every(c=>c.options.method!=="POST"));
});
