import test from "node:test";
import assert from "node:assert/strict";
import {createBillingHandler} from "../supabase/functions/enterprise-developer-billing/handler.mjs";
import {createWebhookHandler} from "../supabase/functions/enterprise-developer-billing-webhook/handler.mjs";
const url="https://api.poddleme.com", attempt="11111111-2222-4333-8444-555555555555", token="a".repeat(64);
const request=(body,auth=true)=>new Request(url,{method:"POST",headers:{"Content-Type":"application/json",Origin:url,...(auth?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
test("checkout requires verified session and configured plan, never trusts price or account input",async()=>{
 let checkoutCalls=0;const h=createBillingHandler({enabled:true,rpc:async(name,args)=>{assert.equal(name,"enterprise_api_checkout_prepare");assert.notEqual(args.p_session,token);assert.equal(args.p_plan,attempt);assert.deepEqual(Object.keys(args).sort(),["p_plan","p_session"]);return {attempt_id:attempt,price:"price_Approved"};},checkout:async(a)=>{checkoutCalls++;assert.equal(a.price,"price_Approved");return "https://checkout.stripe.com/c/pay/test";}});
 assert.equal((await h(request({action:"checkout",plan_id:attempt},false))).status,401);
 const result=await h(request({action:"checkout",plan_id:attempt,price:"price_Bad",account_id:"foreign"}));assert.equal(result.status,200);assert.equal(checkoutCalls,1);
});
test("disabled billing and rejected checkout do not call Stripe",async()=>{
 const h=createBillingHandler({enabled:false,rpc:()=>assert.fail(),checkout:()=>assert.fail()});
 assert.equal((await h(request({action:"checkout",plan_id:attempt}))).status,503);
 const h2=createBillingHandler({enabled:true,rpc:async()=>null,checkout:()=>assert.fail()});
 assert.equal((await h2(request({action:"checkout",plan_id:attempt}))).status,409);
});
const sub={id:"sub_A",customer:"cus_A",livemode:false,metadata:{poddle_api_attempt:attempt},status:"active",current_period_start:100,current_period_end:200,items:{data:[{quantity:1,price:{id:"price_Approved",currency:"usd"}}]},latest_invoice:{status:"paid",subscription:"sub_A",customer:"cus_A",livemode:false,currency:"usd",amount_paid:10000,lines:{data:[{type:"subscription",price:{id:"price_Approved"},quantity:1,period:{start:100,end:200}}]}}};
const event={id:"evt_A",livemode:false,type:"invoice.paid",data:{object:{subscription:"sub_A"}}};
const hook=()=>new Request(url,{method:"POST",headers:{"stripe-signature":"signature"},body:"verified"});
test("signed event refreshes subscription after claim and sends paid facts",async()=>{
 let reads=0,applied;const h=createWebhookHandler({enabled:true,live:false,verify:async()=>event,retrieve:async()=>{reads++;return sub;},rpc:async(name,args)=>{if(name==="enterprise_api_checkout_claim"){assert.equal(reads,1);return 1;}assert.equal(reads,2);applied=args;return "active";}});
 assert.equal((await h(hook())).status,200);assert.equal(applied.p_paid,true);assert.equal(applied.p_price,"price_Approved");assert.equal(applied.p_paid_amount,10000);
});
test("unsigned, wrong mode and non-enterprise subscriptions never provision",async()=>{
 const h=createWebhookHandler({enabled:true,live:false,verify:async()=>{throw Error("bad signature");},retrieve:()=>assert.fail(),rpc:()=>assert.fail()});assert.equal((await h(hook())).status,400);
 const h2=createWebhookHandler({enabled:true,live:true,verify:async()=>event,retrieve:()=>assert.fail(),rpc:()=>assert.fail()});assert.equal((await h2(hook())).status,400);
 const h3=createWebhookHandler({enabled:true,live:false,verify:async()=>event,retrieve:async()=>({...sub,metadata:{}}),rpc:()=>assert.fail()});assert.equal((await h3(hook())).status,200);
});
test("unpaid or wrong-period invoice never grants access; cancellation is terminal",async()=>{
 for(const item of [{...sub,latest_invoice:{...sub.latest_invoice,status:"open"}},{...sub,current_period_start:200,current_period_end:300},{...sub,status:"canceled"}]){
  let facts;const h=createWebhookHandler({enabled:true,live:false,verify:async()=>event,retrieve:async()=>item,rpc:async(name,args)=>{if(name==="enterprise_api_checkout_claim")return 1;facts=args;return "inactive";}});
  assert.equal((await h(hook())).status,200);assert.equal(facts.p_paid,false);assert.equal(facts.p_terminal,item.status==="canceled");
 }
});
test("database failure is retried rather than acknowledged as successful",async()=>{
 const h=createWebhookHandler({enabled:true,live:false,verify:async()=>event,retrieve:async()=>sub,rpc:async(name)=>name==="enterprise_api_checkout_claim"?1:"manual_review"});assert.equal((await h(hook())).status,503);
});

test("subscription usage is retrieved only for verified developer billing account",async()=>{
 let calls=[];const h=createBillingHandler({enabled:true,rpc:async(name,args)=>{calls.push(name);assert.notEqual(args.p_session,token);if(name==="enterprise_api_checkout_catalogue")return [];if(name==="enterprise_api_checkout_customer")return "cus_A";if(name==="enterprise_api_checkout_usage")return {governance_limit:1000,governance_used:40};assert.fail(name);}});
 const res=await h(request({action:"plans"}));assert.equal(res.status,200);assert.deepEqual((await res.json()).usage,{governance_limit:1000,governance_used:40});assert.equal(calls.length,3);
});
