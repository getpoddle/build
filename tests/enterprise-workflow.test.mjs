import test from "node:test";
import assert from "node:assert/strict";
import {runDecisionWorkflow} from "../public/developers/workflow-client.mjs";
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
