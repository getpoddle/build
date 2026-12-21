import {test} from "node:test";
import assert from "node:assert/strict";
import {responseSections,authorizationState,recordedStatus,label,renderResponse,clearResponse} from "../public/developers/decision-response.mjs";

// A minimal element harness exercises the renderer without adding dependencies.
// Real browser APIs used by the renderer are limited to these DOM operations.
class Element {
 constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.children=[];this.attributes={};this.dataset={};this.hidden=false;this.text="";this.listeners={};this.className="";this.classList={add:name=>this.className+=(this.className?" ":"")+name};}
 set textContent(value){this.text=String(value);this.children=[];}
 get textContent(){return this.text+this.children.map(x=>x.textContent).join(" ");}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;this.text="";}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(name,fn){this.listeners[name]=fn;}
 click(){this.listeners.click?.();}
}
const document={createElement(tag){return new Element(this,tag);}};
const root=()=>document.createElement("div");
function all(el,predicate){return [el,...el.children.flatMap(x=>all(x,()=>true))].filter(predicate);}
function buttons(el){return all(el,x=>x.tagName==="button");}
const record={
 status:"ok",decision_id:"test-id",authorization_status:"not_evaluated",offset:0,limit:10,
 decision:{title:"Should we renew?",description:"Decision context",lifecycle_status:"draft"},
 sections:{
  analysis:{status:"completed",result:{synthesis:{executive_summary:"Summary",recommendation:"Seek review",consensus:["Common ground"],conflicts:["Conflict"],blind_spots:["Blind spot"],actions:["Request records"]},agents:[{name:"Risk Analyst",role:"Risk",analysis:"<script>alert(1)</script>"}]},governance_preflight:{status:"review_required",blockers:[{code:"INDEPENDENT_APPROVAL_REQUIRED"}]}},
  evidence_identification:{status:"ok",data:{claims:[{statement:"A recorded claim",source_reference:"Source"}]}},
  reported_outcomes:{status:"ok",reports:[]},
  decision_trail:{status:"ok",data:{events:[]}}
 }
};
test("sections are selected from returned projections only; preflight comes from returned analysis",()=>{
 assert.deepEqual(responseSections(record).map(x=>x.name),["Analysis","Evidence","Review","Results","History"]);
 assert.deepEqual(responseSections({sections:{analysis:{status:"not_available"}}}).map(x=>x.name),["Analysis"]);
 assert.deepEqual(responseSections({sections:{}}),[]);
});
test("status and policy binding never infer execution permissions",()=>{
 assert.deepEqual(recordedStatus("not_available"),["Not available","neutral"]);
 assert.deepEqual(authorizationState({status:"approved"}),["Execution authorization not established","neutral"]);
 assert.equal(authorizationState({status:"review_required",execution_allowed:false,policy_binding:{gate_status:"denied"}})[0],"Execution denied");
 assert.match(authorizationState({status:"review_required",execution_allowed:false,matches_current_inputs:false})[0],/Historical inputs/);
 assert.equal(label("constructor"),"Constructor");
});
test("unified record shows app-style overview, returned sections and read-only content",()=>{
 const el=root();renderResponse(el,record);
 assert.match(el.textContent,/Should we renew/);assert.match(el.textContent,/Seek review/);
 assert.match(el.textContent,/Execution authorization not established/);
 assert.deepEqual(buttons(el).map(x=>x.textContent),["Overview","Analysis","Evidence","Review","Results","History"]);
 for(const [name,phrase] of [["Analysis","Risk Analyst"],["Evidence","A recorded claim"],["Review","Independent approval required"],["Results","No records returned"],["History","Recorded events"]]){
  const button=buttons(el).find(x=>x.textContent===name);button.click();
  assert.equal(button.attributes["aria-pressed"],"true");assert.match(el.textContent,new RegExp(phrase,"i"));
  if(name==="Analysis"){
   assert.match(el.textContent,/<script>alert\(1\)<\/script>/);
   assert.equal(all(el,x=>x.tagName==="script").length,0);
  }
 }
 clearResponse(el);assert.equal(el.hidden,true);assert.equal(el.children.length,0);
});
test("limited and unavailable sections are not presented as completed or populated",()=>{
 const el=root();renderResponse(el,{...record,sections:{analysis:{status:"not_available"}}});
 assert.deepEqual(buttons(el).map(x=>x.textContent),["Overview","Analysis"]);
 assert.match(el.textContent,/No analysis content was returned/);
 assert.doesNotMatch(el.textContent,/Seek review/);
 renderResponse(el,{status:"running",session_id:"s"});
 assert.match(el.textContent,/Analysis is not yet complete/);
});
test("individual API outputs remain readable and unsupported evidence is not promoted",()=>{
 const el=root();
 renderResponse(el,{request_id:"r",analysis:"<img src=x onerror=alert(1)>",advisory_only:true},{route:"/v1/quick-analysis"});
 assert.match(el.textContent,/<img src=x onerror=alert\(1\)>/);assert.equal(all(el,x=>x.tagName==="img").length,0);
 renderResponse(el,{status:"ok",data:[{decision_id:"d",decision_status:"draft"}],offset:0,limit:25},{route:"/v1/decision-ledger"});
 assert.match(el.textContent,/Draft/);assert.match(el.textContent,/Page offset 0/);
 renderResponse(el,{status:"review_required",execution_allowed:false,matches_current_inputs:false,policy_binding:{gate_status:"denied",blockers:[{code:"EVIDENCE_MISSING"}]}});
 assert.match(el.textContent,/new review required/);assert.match(el.textContent,/restoring changed inputs does not revive/i);assert.match(el.textContent,/Evidence missing/i);
 renderResponse(el,{status:"ok",claim_id:"c",statement:"Claim",authorization_status:"not_evaluated",reviews:[{verdict:"supported",matches_current_claim:false}]});
 assert.match(el.textContent,/Historical claim/);assert.match(el.textContent,/do not establish independent source truth/);
 renderResponse(el,{status:"ok",reports:[{observation:"Reported result",review_status:"customer_reported_unverified"}]});
 assert.match(el.textContent,/unverified/i);
});
test("renderer is present on every response path; errors clear views and raw payload remains",async()=>{
 const fs=await import("node:fs/promises");
 for(const [file,targets] of [["workflow.js",['el("view")']],["customer-tools.js",['el("bundle-results")','el("agent-reasons")','el("review-results")','el("outcome-results")']],["explorer.js",['el("result-view")']]]){
  const source=await fs.readFile(new URL("../public/developers/"+file,import.meta.url),"utf8");
  for(const target of targets){assert.ok(source.includes("renderResponse("+target));assert.ok(source.includes("clearResponse("+target));}
  assert.ok(source.includes("JSON.stringify("));assert.doesNotMatch(source,/innerHTML\s*=/);
 }
 const html=await fs.readFile(new URL("../public/developers/index.html",import.meta.url),"utf8");
 for(const id of ["workflow-view","bundle-results","agent-reasons","review-results","outcome-results","result-view"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/response-preview\.html/);
});
test("human recommendations and escalation never change execution permission",()=>{
 const el=root();
 const payload={status:"review_required",execution_allowed:false,matches_current_inputs:true,policy_binding:{gate_status:"review_required"},human_review:{status:"required_reviews_recorded",execution_allowed:false,approval_status:"not_granted",matches_current_inputs:true,current_approval_count:2,required_review_count:2}};
 renderResponse(el,payload);
 assert.match(el.textContent,/Recommendations recorded · execution blocked/);
 assert.match(el.textContent,/Current approval recommendations/);
 assert.match(el.textContent,/No execution permission has been granted/);
 assert.match(authorizationState({...payload,human_review:{...payload.human_review,status:"escalation_required"}})[0],/escalation required/i);
 assert.match(authorizationState({...payload,human_review:{...payload.human_review,status:"rejected"}})[0],/rejected/i);
 assert.match(authorizationState({...payload,human_review:{...payload.human_review,status:"stale",matches_current_inputs:false}})[0],/Historical human review/);
});

test("signed action source mismatch is visible and cannot authorize execution",()=>{
 const el=root();
 renderResponse(el,{status:"review_required",execution_allowed:false,approval_status:"not_granted",matches_current_inputs:true,policy_binding:{gate_status:"review_required"},action_verification:{status:"source_mismatch",proof_level:"registered_source_signature",execution_allowed:false,approval_status:"not_granted",current_match_count:0,mismatch_count:1,recorded_observation_count:1}});
 assert.match(el.textContent,/Execution blocked · signed source mismatch/);
 assert.match(el.textContent,/not proof of source truth or execution permission/);
});

test("permit states never turn historical reviews into execution grants or leak tokens",()=>{
 const el=root();
 renderResponse(el,{status:"review_required",execution_allowed:false,execution_permit:{status:"consumed",permit_id:"example",execution_allowed:false,execution_status:"not_observed"}});
 assert.match(el.textContent,/Permit consumed · external execution not observed/);
 assert.match(el.textContent,/Historical status only/);
 renderResponse(el,{status:"issued",permit_id:"example",permit_token:"secret",execution_allowed:false});
 assert.match(el.textContent,/separate executor must consume/);
 assert.doesNotMatch(el.textContent,/secret/);
 renderResponse(el,{status:"consumed",permit_id:"example",execution_allowed:true,execution_status:"not_observed"});
 assert.match(el.textContent,/external execution not observed/);
 assert.match(el.textContent,/Do not execute from this display/);
});

test("automatic sections show actual coverage and no authorization grant",()=>{
 const el=root();
 renderResponse(el,{...record,response_mode:"automatic",execution_allowed:false,coverage:{included:["analysis"],not_included:["decision_map"]},sections:{analysis:record.sections.analysis}});
 assert.match(el.textContent,/1 eligible sections returned/);assert.match(el.textContent,/Decision Map/);
 assert.match(el.textContent,/Workflow does not grant execution permission/);
 assert.doesNotMatch(el.textContent,/Action review/);
});

test("consumed permits and conflicting signed outcomes are displayed without implying execution or truth",()=>{
 const el=root();
 renderResponse(el,{status:"ok",execution_allowed:false,data:{execution_outcomes:[{permit_id:"example",reconciliation_status:"disputed",verification_level:"registered_assertions_only"}]}});
 assert.match(el.textContent,/Conflicting reports · reconciliation required/);
 assert.match(el.textContent,/not independently established external execution/);
 assert.doesNotMatch(el.textContent,/Action review/);
 renderResponse(el,{...record,response_mode:"automatic",execution_allowed:false,sections:{outcome_intelligence:{status:"ok",data:{execution_outcomes:[{permit_id:"example",reconciliation_status:"matched_signed_reports",reported_outcome:"succeeded"}]}}}});
 buttons(el).find(b=>b.textContent==="Results").click();
 assert.match(el.textContent,/Registered reports agree/);
});

test("Quick Analysis is distinguished from War Room in integrated response",()=>{
 const el=root();
 renderResponse(el,{...record,response_mode:"automatic",sections:{analysis:{status:"completed",analysis_type:"quick_analysis",result:{analysis:"One-model advisory result",advisory_only:true}}}});
 assert.match(el.textContent,/Quick Analysis summary/);
 assert.match(el.textContent,/One-model advisory result/);
 buttons(el).find(b=>b.textContent==="Analysis").click();
 assert.match(el.textContent,/Quick Analysis/);
});

test("human determination never hides the underlying disputed reports",()=>{
 const el=root();
 renderResponse(el,{status:"ok",execution_allowed:false,data:{execution_outcomes:[{permit_id:"example",reconciliation_status:"disputed",verification_level:"registered_assertions_only",human_resolution:{status:"human_determination_recorded",verification_level:"human_determination_only",execution_allowed:false,determined_outcome:"succeeded",required_review_count:2,current_review_count:2}}]}});
 assert.match(el.textContent,/Conflicting reports · reconciliation required/);
 assert.match(el.textContent,/Human determination recorded/);
 assert.match(el.textContent,/Machine reports remain disputed/);
});

test("version-bound outcome measurements and reviews keep historical targets and never certify execution",()=>{
 const el=root();
 const data={metrics:[{id:"m",name:"Revenue",target_value:200}],
  measurements:[{id:"old",version_id:"v1",version_number:1,version_binding:"historical_version",actual_value:110,metric_snapshot:{name:"Revenue",target_value:100}},{id:"bad",version_binding:"invalid_metric_snapshot",metric_snapshot:null}],
  reviews:[{id:"r",version_id:"v2",version_number:2,version_binding:"current_bound_version",review_scope:"decision_version",overall_assessment:"partially_achieved",executive_summary:"Version assessment"}]};
 const outcome={status:"ok",product:"outcome_intelligence",data};
 renderResponse(el,outcome);
 for(const phrase of ["Historical decision version","Current bound version","Metric snapshot mismatch","Committed metric at measurement","Version assessment","not each measurement","no execution permission"])assert.match(el.textContent,new RegExp(phrase,"i"));
 renderResponse(el,{...record,response_mode:"automatic",sections:{outcome_intelligence:outcome}});
 buttons(el).find(b=>b.textContent==="Results").click();
 assert.match(el.textContent,/Historical decision version/);assert.match(el.textContent,/Metric snapshot mismatch/);assert.match(el.textContent,/Version assessment/);
});

test("human custody does not change enterprise decision ownership or approval",()=>{
 const el=root();
 renderResponse(el,{...record,response_mode:"automatic",execution_allowed:false,decision:{...record.decision,owner_kind:"organization",app_handoff_status:"adopted",lifecycle_status:"draft"}});
 assert.match(el.textContent,/Human custody/i);assert.match(el.textContent,/Adopted/);assert.match(el.textContent,/Organization/);assert.match(el.textContent,/Draft/);
 assert.match(el.textContent,/does not grant execution permission/);
});
