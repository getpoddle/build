const allowed = new Set(["https://api.poddleme.com","https://poddleme.com","https://www.poddleme.com"]);
const rawToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), x=>x.toString(16).padStart(2,"0")).join("");
const hash = async token => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,"0")).join("");
const validToken = x => typeof x==="string" && /^[0-9a-f]{64}$/.test(x);
export function createConsoleHandler({enabled,keyIssuance=false,rpc,send,token=rawToken}) {
 return async req=>{
  const origin=req.headers.get("origin");
  const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff",...(allowed.has(origin)?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"content-type, authorization","Access-Control-Allow-Methods":"POST, OPTIONS"}:{})};
  const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
  if(origin&&!allowed.has(origin))return reply(403,{error:"Forbidden"});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
  if(!enabled)return reply(503,{error:"Developer registration is not yet available."});
  if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{error:"JSON required"});
  try {
   // Limit bytes before JSON decoding, including chunked requests.
   const reader=req.body?.getReader(); if(!reader)return reply(400,{error:"Invalid request"});
   let size=0;const chunks=[];for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return reply(413,{error:"Request too large"});}chunks.push(value);}
   const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
   let body;try{body=JSON.parse(new TextDecoder().decode(bytes));}catch{return reply(400,{error:"Invalid request"});}
   if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{error:"Invalid request"});
   if(body.action==="begin"){
    const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
    const company=body.company===undefined?null:typeof body.company==="string"?body.company.trim():"";
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||(company!==null&&(!company||company.length>200)))return reply(400,{error:"Enter a valid email and company name."});
    const challenge=token();
    const permitted=await rpc("enterprise_console_begin",{p_email:email,p_company:company,p_digest:await hash(challenge)});
    if(permitted===true)await send(email,"https://api.poddleme.com/developers/console.html#verify="+challenge);
    // Same response for throttled or unknown addresses.
    return reply(202,{status:"check_email"});
   }
   if(body.action==="verify"){
    if(!validToken(body.token))return reply(400,{error:"Invalid link"});
    const session=token();
    const result=await rpc("enterprise_console_verify",{p_digest:await hash(body.token),p_session:await hash(session)});
    if(!result)return reply(401,{error:"Link expired or already used. Request a new link."});
    if(result.status!=="verified")return reply(200,{status:result.status});
    return reply(200,{status:"verified",session});
   }
   if(["snapshot","signout","issue_key","revoke_key"].includes(body.action)){
    const session=req.headers.get("authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    if(!session)return reply(401,{error:"Sign in again."});
    const digest=await hash(session);
    if(body.action==="signout"){await rpc("enterprise_console_signout",{p_session:digest});return reply(200,{status:"signed_out"});}
    const snapshot=await rpc("enterprise_console_snapshot",{p_session:digest});
    if(!snapshot)return reply(401,{error:"Session expired. Sign in again."});
    if(body.action==="issue_key"){
     if(!keyIssuance)return reply(503,{error:"Self-service key issuance is not yet available."});
     if(!Array.isArray(body.products)||body.products.length<1||body.products.length>15||body.products.some(p=>typeof p!=="string"||!snapshot.products?.some(s=>s.code===p)))return reply(400,{error:"Select licensed features."});
     const credential="pdl_live_"+token();
     const issued=await rpc("enterprise_console_issue_key",{p_session:digest,p_digest:await hash(credential),p_products:[...new Set(body.products)]});
     return issued?reply(201,{...issued,credential}):reply(403,{error:"Key issuance rejected. Check your licence or revoke an unused key."});
    }
    if(body.action==="revoke_key"){
     if(typeof body.key_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.key_id))return reply(400,{error:"Invalid key"});
     const revoked=await rpc("enterprise_console_revoke_key",{p_session:digest,p_key:body.key_id});
     return revoked?reply(200,{status:"revoked"}):reply(403,{error:"Key unavailable"});
    }
    const keys=await rpc("enterprise_console_keys",{p_session:digest});
    return reply(200,{...snapshot,keys,key_issuance_enabled:keyIssuance});
   }
   return reply(400,{error:"Unknown action"});
  }catch{return reply(503,{error:"Service unavailable. Try again later."});}
 };
}
