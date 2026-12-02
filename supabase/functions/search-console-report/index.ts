import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
const origins=new Set(['https://poddleme.com','https://www.poddleme.com']);
const enc=new TextEncoder();
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origins.has(origin)?origin:'https://poddleme.com','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
 const auth=req.headers.get('Authorization')||'';
 if(!auth.startsWith('Bearer '))return reply({error:'Unauthorized'},401);
 const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
 const {data:user,error:authError}=await client.auth.getUser();
 if(authError||!user.user)return reply({error:'Unauthorized'},401);
 const {data:admin,error:adminError}=await client.rpc('is_admin');
 if(adminError||admin!==true)return reply({error:'Forbidden'},403);
 const raw=Deno.env.get('GSC_SERVICE_ACCOUNT_JSON'),property=Deno.env.get('GSC_PROPERTY');
 if(!raw||!property||!['sc-domain:poddleme.com','https://poddleme.com/','https://www.poddleme.com/'].includes(property))return reply({error:'Search Console not configured'},503);
 const input=await req.json().catch(()=>({}));
 const days=input.days??28;if(![7,28,90].includes(days))return reply({error:'Invalid date range'},400);
 const account=JSON.parse(raw);
 if(typeof account.client_email!=='string'||typeof account.private_key!=='string')return reply({error:'Invalid service account configuration'},503);
 const now=Math.floor(Date.now()/1000),aud='https://oauth2.googleapis.com/token';
 const jwt=b64(enc.encode(JSON.stringify({alg:'RS256',typ:'JWT'})))+'.'+b64(enc.encode(JSON.stringify({iss:account.client_email,scope:'https://www.googleapis.com/auth/webmasters.readonly',aud,iat:now,exp:now+3600})));
 const pk=Uint8Array.from(atob(account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'')),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('pkcs8',pk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const assertion=jwt+'.'+b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(jwt))));
 const tokenRes=await fetch(aud,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!tokenRes.ok)return reply({error:'Google authorization failed'},502);
 const token=(await tokenRes.json()).access_token;if(typeof token!=='string')return reply({error:'Google authorization failed'},502);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const date=(offset:number)=>new Date(Date.parse(today+'T00:00:00Z')-offset*86400000).toISOString().slice(0,10);
 const endDate=date(3),startDate=date(days+2);
 const query=async(dimensions:string[],rowLimit:number)=>{
 const r=await fetch('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(property)+'/searchAnalytics/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({startDate,endDate,dimensions,rowLimit,type:'web',dataState:'final'}),signal:AbortSignal.timeout(20000),redirect:'error'});
 if(!r.ok)throw Error('Search Console query failed');
 const body=await r.json();return body.rows??[];
 };
 const [totals,daily,queries,pages,countries,devices]=await Promise.all([query([],1),query(['date'],90),query(['query'],50),query(['page'],50),query(['country'],50),query(['device'],10)]);
 return reply({property,startDate,endDate,totals:totals[0]??null,daily,queries,pages,countries,devices});
 }catch{return reply({error:'Search Console report unavailable'},502);}
});
