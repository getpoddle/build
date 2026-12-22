import test from "node:test";
import assert from "node:assert/strict";
import {createConsoleHandler} from "../supabase/functions/enterprise-developer-console/handler.mjs";
const url="https://api.poddleme.com";
const make=(body,headers={})=>new Request(url,{method:"POST",headers:{"content-type":"application/json",origin:url,...headers},body:JSON.stringify(body)});
test("disabled release and unauthorized origin fail closed",async()=>{
 const h=createConsoleHandler({enabled:false,rpc:()=>assert.fail(),send:()=>assert.fail()});
 assert.equal((await h(make({action:"begin"}))).status,503);
 assert.equal((await h(make({action:"begin"},{origin:"https://other.invalid"}))).status,403);
});
test("registration email uses hashed challenge, never returns it and no app user",async()=>{
 const raw="a".repeat(64);let mail;
 const h=createConsoleHandler({enabled:true,token:()=>raw,rpc:async(name,args)=>{assert.equal(name,"enterprise_console_begin");assert.equal(args.p_email,"dev@example.invalid");assert.equal(args.p_company,"Test Co");assert.notEqual(args.p_digest,raw);return true;},send:async(email,link)=>{mail={email,link};}});
 const r=await h(make({action:"begin",email:" DEV@example.invalid ",company:"Test Co"}));assert.equal(r.status,202);assert.deepEqual(await r.json(),{status:"check_email"});assert.equal(mail.link,url+"/developers/console.html#verify="+raw);
});
test("throttled request returns same response without sending mail",async()=>{
 const h=createConsoleHandler({enabled:true,rpc:async()=>false,send:()=>assert.fail()});
 assert.deepEqual(await (await h(make({action:"begin",email:"a@example.invalid"}))).json(),{status:"check_email"});
});
test("verification returns separate session only after valid DB redemption",async()=>{
 const raw="a".repeat(64),session="b".repeat(64);
 const h=createConsoleHandler({enabled:true,token:()=>session,rpc:async(name,args)=>{assert.equal(name,"enterprise_console_verify");assert.notEqual(args.p_digest,raw);assert.notEqual(args.p_session,session);return {status:"verified"};}});
 assert.deepEqual(await (await h(make({action:"verify",token:raw}))).json(),{status:"verified",session});
});
test("invalid or reused token cannot acquire session; existing contact cannot be claimed",async()=>{
 const raw="a".repeat(64);
 const h=createConsoleHandler({enabled:true,rpc:async()=>null});assert.equal((await h(make({action:"verify",token:raw}))).status,401);
 const h2=createConsoleHandler({enabled:true,rpc:async()=>({status:"existing_company_contact"})});assert.deepEqual(await (await h2(make({action:"verify",token:raw}))).json(),{status:"existing_company_contact"});
});
test("console reads require a separate session, never accept API bearer",async()=>{
 const session="b".repeat(64);
 const h=createConsoleHandler({enabled:true,rpc:async(name,args)=>{assert.notEqual(args.p_session,session);if(name==="enterprise_console_keys")return [];assert.equal(name,"enterprise_console_snapshot");return {company:"Test Co",products:[]};}});
 assert.equal((await h(make({action:"snapshot"}))).status,401);
 assert.equal((await h(make({action:"snapshot"},{authorization:"Bearer pdl_live_"+session}))).status,401);
 assert.equal((await h(make({action:"snapshot"},{authorization:"Bearer "+session}))).status,200);
});
test("malformed and oversized requests rejected before RPC",async()=>{
 const h=createConsoleHandler({enabled:true,rpc:()=>assert.fail()});
 assert.equal((await h(make({action:"begin",email:"invalid"}))).status,400);
 assert.equal((await h(make({action:"begin",email:"a@example.invalid",company:"x".repeat(5000)}))).status,413);
});
test("self-service issuance is separately gated and only returns raw scoped key once",async()=>{
 const token="b".repeat(64),raw="c".repeat(64);let issued=0;
 const rpc=async(name,args)=>{
  if(name==="enterprise_console_snapshot")return {company:"Test",products:[{code:"decision_ledger"}]};
  assert.equal(name,"enterprise_console_issue_key");assert.notEqual(args.p_digest,"pdl_live_"+raw);assert.deepEqual(args.p_products,["decision_ledger"]);issued++;return {id:"new",expires_at:"2030-01-01"};
 };
 const req=products=>make({action:"issue_key",products},{authorization:"Bearer "+token});
 const disabled=createConsoleHandler({enabled:true,keyIssuance:false,rpc});
 assert.equal((await disabled(req(["decision_ledger"]))).status,503);
 const h=createConsoleHandler({enabled:true,keyIssuance:true,rpc,token:()=>raw});
 assert.equal((await h(req(["war_room"]))).status,400);
 const r=await h(req(["decision_ledger"]));assert.equal(r.status,201);assert.equal((await r.json()).credential,"pdl_live_"+raw);assert.equal(issued,1);
});
