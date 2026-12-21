import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';

const source=(await readFile(new URL('../supabase/functions/platform-invitations/index.ts',import.meta.url),'utf8'))
 .replace(/^import .*;\n/gm,'');
const account='00000000-0000-4000-8000-000000000001';
const member='00000000-0000-4000-8000-000000000002';
const org='00000000-0000-4000-8000-000000000003';
const contract='00000000-0000-4000-8000-000000000004';
const requestId='00000000-0000-4000-8000-000000000005';
const invite='00000000-0000-4000-8000-000000000006';
let revision=0;
async function fixture({admin=true,enabled=true,providerOk=true,memberGranted=true,entitled=true}={}){
 const sends=[],writes=[],rpcCalls=[];let handler;
 const data={
  enterprise_accounts:{id:account,status:'active',organization_id:org,technical_contact_email:'api@example.invalid',primary_contact_email:'primary@example.invalid'},
  enterprise_contracts:[{id:contract}],
  enterprise_licences:[{contract_id:contract,organization_id:org}],
  enterprise_api_entitlements:entitled?[{contract_id:contract,product_code:'decision_ledger'}]:[],
  enterprise_api_products:[{code:'decision_ledger'}],
  platform_invitations:[]
 };
 const service={from(table){
  const chain={
   select(){return chain;},eq(){return chain;},is(){return chain;},lte(){return chain;},gte(){return chain;},gt(){return chain;},order(){return chain;},limit(){return chain;},
   maybeSingle(){return Promise.resolve({data:table==='platform_invitations'?{id:invite}:data[table],error:null});},
   update(value){writes.push([table,value]);return chain;},
   insert(value){writes.push([table,value]);return Promise.resolve({error:null});},
   then(resolve){return Promise.resolve({data:data[table],error:null}).then(resolve);}
  };return chain;
 },rpc:async(name,args)=>{rpcCalls.push([name,args]);return {data:invite,error:null};}};
 const client={auth:{getUser:async()=>({data:{user:{id:member}},error:null})},rpc:async(name,args)=>{
  rpcCalls.push([name,args]);
  if(name==='is_admin')return {data:admin,error:null};
  if(name==='enterprise_api_admin_developers')return {data:memberGranted?[{user_id:member}]:[],error:null};
  if(name==='enterprise_api_admin_developer_candidates')return {data:[{user_id:member,email:'member@example.invalid'}],error:null};
  throw new Error('Unexpected RPC');
 }};
 globalThis.__inviteTest={createClient:(_url,key)=>key==='service-fixture'?service:client,Deno:{serve(fn){handler=fn;},env:{get:k=>({SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'service-fixture',PLATFORM_INVITATIONS_ENABLED:String(enabled),RESEND_API_KEY:'provider-fixture'})[k]}},fetch:async(url,options)=>{sends.push({url,body:JSON.parse(options.body),headers:options.headers});return {ok:providerOk};}};
 const js=stripTypeScriptTypes('const {createClient,Deno,fetch}=globalThis.__inviteTest;\n'+source+'\nexport const fixtureRevision='+(++revision),{mode:'transform'});
 await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
 delete globalThis.__inviteTest;
 const call=async(body)=>{const r=await handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer fixture',Origin:'https://poddleme.com','Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()};};
 return {call,sends,writes,rpcCalls};
}
const platform={action:'send',email:'new@example.invalid',access_type:'demonstration',enable_war_room:false,licence_days:30,authorized_users:1,max_workspaces:5,max_departments:1,ai_session_limit:20};
const api={action:'api_invite',account_id:account,request_id:requestId};
test('platform invitation readiness and provider submission with single-use token',async()=>{
 const f=await fixture();assert.equal((await f.call({action:'list'})).body.send_ready,true);
 const r=await f.call(platform);assert.equal(r.status,200);assert.equal(r.body.delivery_status,'submitted');
 assert.equal(f.sends.length,1);assert.deepEqual(f.sends[0].body.to,['new@example.invalid']);
 assert.match(f.sends[0].body.html,/#join-platform\/[a-f0-9]{64}/);
 const args=f.rpcCalls.find(([n])=>n==='create_platform_invitation')[1];
 assert.match(args.p_token_hash,/^[a-f0-9]{64}$/);assert.ok(!f.sends[0].body.html.includes(args.p_token_hash));
 assert.deepEqual(f.writes[0],['platform_invitations',{delivery_status:'submitted'}]);
});
test('platform release gate and provider failure remain explicit',async()=>{
 const a=await fixture({enabled:false});assert.equal((await a.call({action:'list'})).body.send_ready,false);assert.equal((await a.call(platform)).status,503);assert.equal(a.sends.length,0);
 const b=await fixture({providerOk:false});assert.equal((await b.call(platform)).status,502);assert.deepEqual(b.writes[0],['platform_invitations',{delivery_status:'failed'}]);
});
test('API-only email uses stored contact, does not send keys or grant access',async()=>{
 const f=await fixture();const r=await f.call({...api,email:'attacker@example.invalid'});
 assert.equal(r.status,200);assert.deepEqual(f.sends[0].body.to,['api@example.invalid']);assert.match(f.sends[0].body.html,/api\.poddleme\.com\/developers/);assert.doesNotMatch(f.sends[0].body.html,/pdl_live_|provider-fixture|service-fixture/);
 assert.equal(f.writes[0][1].action,'api_invitation_submitted');assert.ok(!f.rpcCalls.some(([n])=>n==='enterprise_api_admin_developer_access'));
});
test('member email requires an existing tenant-bound portal grant',async()=>{
 const denied=await fixture({memberGranted:false});assert.equal((await denied.call({...api,user_id:member})).status,409);assert.equal(denied.sends.length,0);
 const f=await fixture();assert.equal((await f.call({...api,user_id:member})).status,200);assert.deepEqual(f.sends[0].body.to,['member@example.invalid']);assert.match(f.sends[0].body.html,/#enterprise-api/);
});
test('API invitation fails closed for non-admin, no entitlement and provider errors',async()=>{
 const a=await fixture({admin:false});assert.equal((await a.call(api)).status,403);assert.equal(a.sends.length,0);
 const b=await fixture({entitled:false});assert.equal((await b.call(api)).status,409);assert.equal(b.sends.length,0);
 const c=await fixture({providerOk:false});assert.equal((await c.call(api)).status,502);assert.equal(c.writes[0][1].action,'api_invitation_failed');
});
