import {parseAgentGrant,parseAgentAction} from "./enterprise-agent-contract.ts";
import {parseDecisionInput,parseDecisionSubmission,parseBundleQuery} from "./enterprise-decision-contract.ts";
import {parseWarRoomInput,parseWarRoomSynthesis} from "./enterprise-war-room-contract.ts";
import {reserveEnterpriseRequest} from "./enterprise-api-gateway.ts";
function assert(ok:unknown){if(!ok)throw Error("Assertion failed");}
Deno.test("strict input contract",()=>{assert(parseWarRoomInput({question:" test "}).question==="test");for(const value of [{question:""},{question:"x".repeat(4001)},{question:"x",context:"x".repeat(12001)},{question:"x",account_id:"foreign"},null]){let rejected=false;try{parseWarRoomInput(value);}catch{rejected=true;}assert(rejected);}});
Deno.test("gateway rejects missing credentials and invalid id before RPC",async()=>{let calls=0;const client={rpc:async()=>{calls++;return {data:null,error:null};}};assert((await reserveEnterpriseRequest(client,new Request("https://example.invalid"),"war_room")).http===401);assert((await reserveEnterpriseRequest(client,new Request("https://example.invalid",{headers:{authorization:"Bearer pdl_live_"+"a".repeat(64)}}),"war_room")).http===400);assert(calls===0);});
Deno.test("gateway hashes credentials and maps reservation outcomes",async()=>{const req=new Request("https://example.invalid",{headers:{authorization:"Bearer pdl_live_"+"a".repeat(64),"idempotency-key":"12345678-1234-1234-1234-123456789abc"}});for(const [status,http] of [["accepted",200],["duplicate",409],["quota_exceeded",429],["rate_limited",429],["unauthorized",401],["unknown",503]] as const){const client={rpc:async(name:string,args:Record<string,unknown>)=>{assert(name==="enterprise_api_reserve_request");assert(typeof args.p_digest==="string"&&/^[a-f0-9]{64}$/.test(args.p_digest));assert(args.p_product==="war_room");return {data:{status,account_id:"a",key_id:"k"},error:null};}};assert((await reserveEnterpriseRequest(client,req,"war_room")).http===http);}});

Deno.test("synthesis accepts structured JSON and fenced JSON, rejects incomplete output",()=>{
 const valid={executive_summary:"Summary",recommendation:"Review",consensus:[],conflicts:[],blind_spots:[],actions:[]};
 assert(parseWarRoomSynthesis(JSON.stringify(valid)).recommendation==="Review");
 assert(parseWarRoomSynthesis("\x60\x60\x60json\n"+JSON.stringify(valid)+"\n\x60\x60\x60").executive_summary==="Summary");
 for(const bad of ["{}", "not JSON", JSON.stringify({...valid,actions:[1]}),JSON.stringify({...valid,recommendation:" "})]){let rejected=false;try{parseWarRoomSynthesis(bad);}catch{rejected=true;}assert(rejected);}
});

Deno.test("combined reservation requires atomic session identifier",async()=>{
 const req=new Request("https://example.invalid",{headers:{authorization:"Bearer pdl_live_"+"a".repeat(64),"idempotency-key":"12345678-1234-1234-1234-123456789abc"}});
 const client={rpc:async(name:string,args:Record<string,unknown>)=>{assert(name==="enterprise_api_begin_war_room");assert(!("p_product" in args));return {data:{status:"accepted",account_id:"a",key_id:"k",session_id:"s"},error:null};}};
 assert((await reserveEnterpriseRequest(client,req,"war_room",true)).http===200);
});

Deno.test("linked War Room parses one optional UUID without accepting tenant or actor overrides",()=>{
 const id="12345678-1234-1234-1234-123456789abc";
 assert(parseWarRoomInput({question:"example",decision_id:id}).decision_id===id);
 for(const input of [{question:"x",decision_id:"bad"},{question:"x",decision_id:null},{question:"x",decision_id:id,account_id:"foreign"},{question:"x",decision_id:id,actor_id:"fake"}]){
  let rejected=false;try{parseWarRoomInput(input);}catch{rejected=true;}assert(rejected);
 }
});
Deno.test("linked reservation routes through tenant-authorized RPC and rejects incorrect link confirmation",async()=>{
 const id="12345678-1234-1234-1234-123456789abc";
 const req=new Request("https://example.invalid",{headers:{authorization:"Bearer pdl_live_"+"a".repeat(64),"idempotency-key":id}});
 for(const [status,http,confirmed] of [["accepted",200,id],["accepted",503,"other"],["unauthorized",401,id],["duplicate",409,id]] as const){
  const client={rpc:async(name:string,args:Record<string,unknown>)=>{
   assert(name==="enterprise_api_enqueue_linked_war_room");assert(args.p_decision===id);
   assert(JSON.stringify(args.p_input)===JSON.stringify({question:"example"}));
   return {data:{status,account_id:"a",key_id:"k",session_id:"s",decision_id:confirmed},error:null};
  }};
  assert((await reserveEnterpriseRequest(client,req,"war_room",true,{question:"example",decision_id:id})).http===http);
 }
 const old={rpc:async(name:string,args:Record<string,unknown>)=>{assert(name==="enterprise_api_enqueue_war_room");assert(JSON.stringify(args.p_input)===JSON.stringify({question:"example",context:""}));return {data:{status:"accepted",account_id:"a",key_id:"k",session_id:"s"},error:null};}};
 assert((await reserveEnterpriseRequest(old,req,"war_room",true,{question:"example",context:""})).http===200);
});

Deno.test("API-only decisions need no user identity and reject client-selected principal fields",()=>{
 const value=parseDecisionInput({title:" New decision ",description:" Synthetic ",source_system:"ERP",external_reference:"test-1"});
 assert(value.title==="New decision"&&value.description==="Synthetic"&&value.source_system==="ERP");
 for(const bad of [{title:"x",description:"y",owner_id:"fake"},{title:"x",description:"y",account_id:"foreign"},{title:"x",description:"y",organization_id:"foreign"},{title:"x",description:"y",status:"approved"},{title:"x",description:"y",is_public:true},{title:"x",description:"y",category:"invalid"},{title:"x",description:" "},{title:"x",description:"y",source_system:12},{title:"x",description:"y",external_reference:"x".repeat(501)}]){
  let rejected=false;try{parseDecisionInput(bad);}catch{rejected=true;}assert(rejected);
 }
});

Deno.test("governance input accepts only unverified external claims and rejects privilege fields",()=>{
 const base={title:"Q",description:"C"};
 assert(parseDecisionSubmission(base).workflow==="register");
 assert(parseDecisionSubmission({...base,workflow:"governance",evidence:[{statement:" claim ",source_reference:"DOC"}]}).evidence[0].statement==="claim");
 for(const bad of [{...base,workflow:"analysis",evidence:[]},{...base,workflow:"governance",evidence:[{statement:"claim",verification_status:"verified"}]},{...base,workflow:"governance",evidence:Array(6).fill({statement:"claim"})},{...base,workflow:"governance",authorization_status:"approved"},{...base,workflow:"governance",evidence:[{statement:""}]}]){
  let rejected=false;try{parseDecisionSubmission(bad);}catch{rejected=true;}assert(rejected);
 }
});

Deno.test("bundle query requires explicit distinct allowed sections, bounded pages and one decision ID",()=>{
 const id="12345678-1234-1234-1234-123456789abc";
 const accepted=parseBundleQuery(new URLSearchParams("decision_id="+id+"&include=analysis,evidence_verification"));
 assert(accepted.decision===id&&accepted.request===null&&accepted.sections.length===2&&accepted.limit===10&&accepted.offset===0);
 const recovered=parseBundleQuery(new URLSearchParams('request_id='+id+'&include=analysis,reported_outcomes'));
 assert(recovered.request===id&&recovered.decision===null&&recovered.sections.length===2);
 for(const q of ["include=analysis","request_id=bad&include=analysis","request_id="+id+"&request_id="+id+"&include=analysis","decision_id="+id+"&include=analysis,analysis","decision_id="+id+"&include=all","decision_id="+id+"&include=analysis&limit=26","decision_id="+id+"&include=analysis&offset=-1","decision_id="+id+"&include=analysis&request_id="+id,"decision_id="+id+"&include=analysis&include=decision_trail","decision_id="+id+"&include=analysis&account_id=foreign","decision_id="+id+"&include=analysis,decision_trail,decision_replay,decision_map,decision_ownership,decision_assurance,decision_exposure"]){
  let rejected=false;try{parseBundleQuery(new URLSearchParams(q));}catch{rejected=true;}assert(rejected);
 }
});

Deno.test("dedicated agents reject caller-chosen identities, unknown fields and unsafe amounts",()=>{
 const grant={agent_name:"Agent",action_code:"erp.purchase_order.create",category:"financial",max_amount_minor:10000,currency:"EUR",authority_reference:"DOC-1"};
 const action={decision_id:"12345678-1234-1234-1234-123456789abc",action_code:grant.action_code,amount_minor:10000,currency:"EUR",external_reference:"PO-1",action_digest:"f".repeat(64)};
 assert(parseAgentGrant(grant).max_amount_minor===10000&&parseAgentAction(action).action.action_code===grant.action_code);
 for(const bad of [{...grant,agent_id:"fake"},{...grant,category:"unknown"},{...grant,max_amount_minor:-1},{...grant,max_amount_minor:1.5},{...grant,authority_reference:" "}]){let rejected=false;try{parseAgentGrant(bad);}catch{rejected=true;}assert(rejected);}
 for(const bad of [{...action,execution_allowed:true},{...action,agent_id:"fake"},{...action,account_id:"foreign"},{...action,amount_minor:"1"},{...action,amount_minor:1e13},{...action,action_digest:"bad"},{...action,currency:"eur"}]){let rejected=false;try{parseAgentAction(bad);}catch{rejected=true;}assert(rejected);}
});

Deno.test("automatic workflow and selectors require strict shape, bounded pages and flags",async()=>{
 const {parseAutomaticQuery,parseDecisionSubmission,automaticResponseEnabled}=await import("./enterprise-decision-contract.ts");
 const id="00000000-0000-4000-8000-000000000001";
 if(parseDecisionSubmission({title:"Q",description:"Context",workflow:"unified",evidence:[{statement:"Unverified"}]}).workflow!=="unified")throw Error("Unified submission rejected");
 const good=parseAutomaticQuery(new URLSearchParams({request_id:id,view:"unified"}));
 if(good.request!==id||good.decision!==null||good.limit!==5)throw Error("Wrong defaults");
 if(!automaticResponseEnabled(()=>"true")||automaticResponseEnabled(k=>k==="ENTERPRISE_DECISION_BUNDLE_ENABLED"?undefined:"true"))throw Error("Flag failure");
 for(const bad of ["request_id="+id+"&view=unified&include=analysis","request_id="+id+"&view=unified&limit=26","request_id="+id+"&view=unified&decision_id="+id,"request_id="+id+"&view=unified&view=unified"]){
  let denied=false;try{parseAutomaticQuery(new URLSearchParams(bad));}catch{denied=true;}if(!denied)throw Error("Invalid automatic selector accepted");
 }
});
