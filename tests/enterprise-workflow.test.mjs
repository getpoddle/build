import test from "node:test";
import assert from "node:assert/strict";
import {runDecisionWorkflow,getUnifiedDecisionRecord} from "../public/developers/workflow-client.mjs";
const requestId="00000000-0000-4000-8000-000000000001";
const response=(status,stage)=>new Response(JSON.stringify({request_id:requestId,status:stage,decision_id:"d",session_id:"s"}),{status,headers:{"Content-Type":"application/json"}});
test("one submission then status reads until complete",async()=>{
 const calls=[];const updates=[];
 const result=await runDecisionWorkflow({key:"synthetic",requestId,input:{title:"Question",description:"Context"},sleep:async()=>{},onUpdate:d=>updates.push(d.status),fetcher:async(url,options)=>{calls.push([url,options]);return calls.length===1?response(202,"running"):response(200,"completed");}});
 assert.equal(result.status,"completed");assert.deepEqual(updates,["running","completed"]);assert.equal(calls.length,2);assert.equal(calls[0][1].method,"POST");assert.equal(JSON.parse(calls[0][1].body).workflow,"analysis");assert.equal(calls[0][1].headers["Idempotency-Key"],requestId);assert.equal(calls[1][1].method,"GET");assert.equal(calls[1][0],"/v1/decisions?request_id="+requestId);
});
test("ambiguous response never retries POST",async()=>{
 let count=0;await assert.rejects(runDecisionWorkflow({key:"synthetic",requestId,input:{title:"Q",description:"C"},onUpdate:()=>{},fetcher:async()=>{count++;throw Error("network");}}));assert.equal(count,1);
});
test("recovery only reads and polling is bounded",async()=>{
 let count=0;const r=await runDecisionWorkflow({key:"synthetic",requestId,maxChecks:2,sleep:async()=>{},onUpdate:()=>{},fetcher:async(url,options)=>{count++;assert.equal(options.method,"GET");return response(200,"running");}});assert.equal(count,3);assert.equal(r.status,"running");
});
test("foreign response is rejected",async()=>{
 await assert.rejects(runDecisionWorkflow({key:"synthetic",requestId,onUpdate:()=>assert.fail(),fetcher:async()=>new Response(JSON.stringify({request_id:"other",status:"completed"}))}),/Unexpected/);
});

test("governance request carries category and unverified evidence in one POST",async()=>{
 const evidence=[{statement:"Customer claim",source_reference:"DOC-1"}];let count=0;
 const r=await runDecisionWorkflow({key:"synthetic",requestId,input:{title:"Q",description:"C",workflow:"governance",category:"financial",evidence},onUpdate:()=>{},fetcher:async(url,options)=>{count++;const body=JSON.parse(options.body);assert.equal(body.workflow,"governance");assert.deepEqual(body.evidence,evidence);assert.equal(body.category,"financial");return response(200,"completed");}});
 assert.equal(r.status,"completed");assert.equal(count,1);
});


test("one unified read uses the original registration request and exactly the selected sections",async()=>{
 const data={status:"ok",decision_id:"d",request_id:requestId,authorization_status:"not_evaluated",sections:{analysis:{status:"completed"},decision_trail:{status:"ok"}}};
 let calls=0;
 const r=await getUnifiedDecisionRecord({key:"synthetic",requestId,sections:["analysis","decision_trail"],fetcher:async(url,options)=>{
  calls++;assert.equal(options.method,"GET");assert.equal(options.headers.Authorization,"Bearer synthetic");
  const parsed=new URL(url,"https://example.invalid");assert.equal(parsed.searchParams.get("request_id"),requestId);assert.equal(parsed.searchParams.get("include"),"analysis,decision_trail");assert.equal(parsed.searchParams.has("decision_id"),false);
  return new Response(JSON.stringify(data));
 }});
 assert.deepEqual(r,data);assert.equal(calls,1);
});
test("unified record rejects partial, foreign and execution-authorizing responses",async()=>{
 for(const data of [{request_id:"foreign",authorization_status:"not_evaluated",sections:{analysis:{}}},{request_id:requestId,authorization_status:"approved",sections:{analysis:{}}},{request_id:requestId,authorization_status:"not_evaluated",sections:{}}]){
  await assert.rejects(getUnifiedDecisionRecord({key:"synthetic",requestId,sections:["analysis"],fetcher:async()=>new Response(JSON.stringify({status:"ok",decision_id:"d",...data}))}),/Unexpected/);
 }
 await assert.rejects(getUnifiedDecisionRecord({key:"synthetic",requestId,sections:["analysis","analysis"],fetcher:async()=>assert.fail()}),/Invalid/);
});

test("automatic workflow submits once, polls without a section list and returns full eligible record",async()=>{
 const all=["analysis","decision_trail","decision_replay","decision_map","decision_ownership","decision_assurance","decision_exposure","delegation_of_authority","evidence_identification","evidence_verification","outcome_intelligence","reported_outcomes","pattern_intelligence","governance_report"];
 const final={status:"ok",response_mode:"automatic",request_id:requestId,decision_id:"d",decision:{decision_id:"d"},authorization_status:"not_evaluated",execution_allowed:false,analysis_status:"completed",sections:{analysis:{status:"completed"},decision_trail:{status:"ok"}},coverage:{included:all.slice(0,2),not_included:all.slice(2)}};
 const calls=[];const updates=[];
 const r=await runDecisionWorkflow({key:"synthetic",requestId,input:{title:"Q",description:"C",workflow:"unified"},sleep:async()=>{},onUpdate:d=>updates.push(d.status),fetcher:async(url,options)=>{
  calls.push([url,options]);return new Response(JSON.stringify(calls.length===1?{status:"running",response_mode:"automatic",request_id:requestId,decision_id:"d",execution_allowed:false,authorization_status:"not_evaluated"}:final),{status:calls.length===1?202:200});
 }});
 assert.deepEqual(r,final);assert.deepEqual(updates,["running","ok"]);assert.equal(calls.length,2);
 assert.equal(JSON.parse(calls[0][1].body).workflow,"unified");assert.equal(calls[1][1].method,"GET");assert.equal(calls[1][0],"/v1/decisions?request_id="+requestId+"&view=unified");
 for(const bad of [{...final,execution_allowed:true},{...final,coverage:{included:["analysis"],not_included:all.slice(1)}},{...final,request_id:"foreign"},{...final,decision:{decision_id:"other"}}]){
  await assert.rejects(runDecisionWorkflow({key:"synthetic",requestId,automatic:true,onUpdate:()=>assert.fail(),fetcher:async()=>new Response(JSON.stringify(bad))}),/Unexpected/);
 }
});

test("linked Quick Analysis sends one explicit quick submission and polls automatic response",async()=>{
 const all=["analysis","decision_trail","decision_replay","decision_map","decision_ownership","decision_assurance","decision_exposure","delegation_of_authority","evidence_identification","evidence_verification","outcome_intelligence","reported_outcomes","pattern_intelligence","governance_report"];
 const final={status:"ok",response_mode:"automatic",request_id:requestId,decision_id:"d",decision:{decision_id:"d"},authorization_status:"not_evaluated",execution_allowed:false,analysis_status:"completed",sections:{analysis:{status:"completed",analysis_type:"quick_analysis",result:{analysis:"Advisory response",advisory_only:true}}},coverage:{included:["analysis"],not_included:all.slice(1)}};
 let count=0;
 const r=await runDecisionWorkflow({key:"synthetic",requestId,input:{title:"Q",description:"C",workflow:"quick"},sleep:async()=>{},onUpdate:()=>{},fetcher:async(url,options)=>{
  count++;
  if(count===1){assert.equal(options.method,"POST");assert.equal(JSON.parse(options.body).workflow,"quick");return new Response(JSON.stringify({status:"running",response_mode:"automatic",request_id:requestId,decision_id:"d",execution_allowed:false,authorization_status:"not_evaluated",analysis_type:"quick_analysis"}),{status:202});}
  assert.equal(options.method,"GET");assert.equal(url,"/v1/decisions?request_id="+requestId+"&view=unified");return new Response(JSON.stringify(final));
 }});
 assert.deepEqual(r,final);assert.equal(count,2);
});
