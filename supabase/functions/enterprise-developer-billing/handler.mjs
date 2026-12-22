const origins=new Set(["https://api.poddleme.com","https://poddleme.com","https://www.poddleme.com"]);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createBillingHandler({enabled,rpc,checkout,portal}){
 return async req=>{
  const origin=req.headers.get("origin");const headers={"Content-Type":"application/json","Cache-Control":"no-store",Vary:"Origin",...(origins.has(origin)?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"content-type, authorization","Access-Control-Allow-Methods":"POST, OPTIONS"}:{})};
  const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
  if(origin&&!origins.has(origin))return reply(403,{error:"Forbidden"});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
  if(!enabled)return reply(503,{error:"Self-service subscriptions are not yet available."});
  const session=req.headers.get("authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if(!session)return reply(401,{error:"Sign in again."});
  if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"JSON required"});
  try{
   const reader=req.body?.getReader();if(!reader)return reply(400,{error:"Invalid request"});
   const parts=[];let n=0;for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>2048){await reader.cancel();return reply(413,{error:"Request too large"});}parts.push(value);}
   const bytes=new Uint8Array(n);let i=0;for(const p of parts){bytes.set(p,i);i+=p.length;}
   let body;try{body=JSON.parse(new TextDecoder().decode(bytes));}catch{return reply(400,{error:"Invalid request"});}
   if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{error:"Invalid request"});
   const digest=await hash(session);
   if(body.action==="plans"){const plans=await rpc("enterprise_api_checkout_catalogue",{p_session:digest});if(!plans)return reply(401,{error:"Sign in again."});const customer=await rpc("enterprise_api_checkout_customer",{p_session:digest});const usage=customer?await rpc("enterprise_api_checkout_usage",{p_session:digest}):null;return reply(200,{plans,can_manage:Boolean(customer),usage});}
   if(body.action==="checkout"){
    if(typeof body.plan_id!=="string"||!uuid.test(body.plan_id))return reply(400,{error:"Select a subscription."});
    const attempt=await rpc("enterprise_api_checkout_prepare",{p_session:digest,p_plan:body.plan_id});
    if(!attempt)return reply(409,{error:"Checkout unavailable. Check your subscription or contact sales."});
    const url=await checkout(attempt);
    return reply(200,{url});
   }
   if(body.action==="manage"){
    const customer=await rpc("enterprise_api_checkout_customer",{p_session:digest});
    if(!customer)return reply(404,{error:"No active billing account."});
    const url=await portal(customer);return reply(200,{url});
   }
   return reply(400,{error:"Unknown action"});
  }catch{return reply(503,{error:"Billing unavailable. Try again later."});}
 };
}
