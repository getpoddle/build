import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
const origins=new Set(['https://poddleme.com','https://www.poddleme.com']);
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
 const key=Deno.env.get('POSTHOG_PERSONAL_API_KEY'), project=Deno.env.get('POSTHOG_PROJECT_ID'), host=Deno.env.get('POSTHOG_API_HOST');
 if(!key||!project||!/^\d+$/.test(project)||!host||!['https://us.posthog.com','https://eu.posthog.com'].includes(host))return reply({error:'PostHog reporting not configured'},503);
 const query="SELECT properties.ai_engine, count() FROM events WHERE event = 'ai_referral_landing' AND timestamp >= now() - INTERVAL 28 DAY AND properties.ai_engine IN ('ChatGPT','Claude','Gemini','Perplexity','Copilot') GROUP BY properties.ai_engine";
 const res=await fetch(host+'/api/projects/'+project+'/query/',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({query:{kind:'HogQLQuery',query}}),signal:AbortSignal.timeout(20000),redirect:'error'});
 if(!res.ok)return reply({error:'PostHog query unavailable'},502);
 const body=await res.json();
 if(!Array.isArray(body.results))return reply({error:'Invalid report response'},502);
 const counts:Record<string,number>={ChatGPT:0,Claude:0,Gemini:0,Perplexity:0,Copilot:0};
 for(const row of body.results){if(!Array.isArray(row)||!Object.hasOwn(counts,row[0])||!Number.isSafeInteger(Number(row[1]))||Number(row[1])<0)return reply({error:'Invalid report response'},502);counts[row[0]]=Number(row[1]);}
 return reply({counts,asOf:new Date().toISOString(),days:28});
 }catch{return reply({error:'Report unavailable'},502);}
});
