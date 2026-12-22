const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const subscriptionEvents=new Set(["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","invoice.paid","invoice.payment_failed","checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed"]);
const id=x=>typeof x==="string"?x:x?.id;
export function createWebhookHandler({enabled,live,verify,retrieve,rpc}){
 return async req=>{
  const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
  if(!enabled)return reply(503,{error:"Webhook disabled"});
  const signature=req.headers.get("stripe-signature");if(!signature)return reply(400,{error:"Invalid signature"});
  let event;
  try{
   const reader=req.body?.getReader();if(!reader)return reply(400,{error:"Invalid body"});let size=0;const chunks=[];for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();return reply(413,{error:"Too large"});}chunks.push(value);}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
   event=await verify(new TextDecoder().decode(bytes),signature);
  }catch{return reply(400,{error:"Invalid signature"});}
  if(event.livemode!==live)return reply(400,{error:"Incorrect Stripe mode"});
  const object=event.data?.object;
  if(!object)return reply(400,{error:"Invalid event"});
  try{
   if(event.type==="checkout.session.expired"){
    const attempt=object.metadata?.poddle_api_attempt;
    if(typeof attempt==="string"&&uuid.test(attempt)&&object.status==="expired"&&!object.subscription)await rpc("enterprise_api_checkout_expire",{p_attempt:attempt});
    return reply(200,{received:true});
   }
   if(!subscriptionEvents.has(event.type))return reply(200,{received:true});
   const subId=event.type.startsWith("customer.subscription.")?object.id:id(object.subscription);
   if(typeof subId!=="string"||!/^sub_[A-Za-z0-9]+$/.test(subId))return reply(200,{received:true});
   const first=await retrieve(subId);
   const attempt=first.metadata?.poddle_api_attempt, customer=id(first.customer);
   if(typeof attempt!=="string"||!uuid.test(attempt))return reply(200,{received:true}); // Not an API subscription.
   if(first.livemode!==live||first.id!==subId||typeof customer!=="string")return reply(400,{error:"Invalid subscription"});
   const generation=await rpc("enterprise_api_checkout_claim",{p_attempt:attempt,p_subscription:subId,p_customer:customer,p_event:event.id});
   if(generation===0)return reply(200,{received:true});
   if(generation==null)return reply(503,{error:"Subscription binding unresolved"});
   // Refresh after the generation claim. Never use an old event payload for entitlement state.
   const sub=await retrieve(subId);
   if(sub.id!==subId||sub.livemode!==live||id(sub.customer)!==customer||sub.metadata?.poddle_api_attempt!==attempt)throw Error("Subscription mismatch");
   const item=sub.items?.data?.length===1?sub.items.data[0]:null;
   const invoice=sub.latest_invoice;
   const line=invoice?.lines?.data?.find(x=>x.type==="subscription"&&id(x.price)===item?.price?.id&&x.quantity===1&&x.period?.start===sub.current_period_start&&x.period?.end===sub.current_period_end);
   const paid=!!line&&sub.status==="active"&&item?.quantity===1&&invoice&&typeof invoice==="object"&&invoice.status==="paid"&&id(invoice.subscription)===subId&&id(invoice.customer)===customer&&invoice.livemode===live&&invoice.currency===item.price.currency;
   const terminal=["canceled","incomplete_expired"].includes(sub.status);
   const result=await rpc("enterprise_api_checkout_apply",{p_attempt:attempt,p_generation:generation,p_event:event.id,p_subscription:subId,p_customer:customer,p_price:item?.price?.id??null,p_currency:item?.price?.currency??null,p_paid_amount:Number.isSafeInteger(invoice?.amount_paid)?invoice.amount_paid:0,p_paid:Boolean(paid),p_terminal:terminal,p_start:Number.isSafeInteger(sub.current_period_start)?new Date(sub.current_period_start*1000).toISOString():null,p_end:Number.isSafeInteger(sub.current_period_end)?new Date(sub.current_period_end*1000).toISOString():null});
   if(result==="manual_review"||result==="stale"||result==="rejected")return reply(503,{error:"Provisioning pending reconciliation"});
   if(!["active","inactive","duplicate"].includes(result))return reply(503,{error:"Provisioning not confirmed"});
   return reply(200,{received:true});
  }catch{return reply(503,{error:"Provisioning retry required"});}
 };
}
