// Read-only presentation of returned API data. No requests, storage, HTML parsing,
// credential access, or inference of authorization. Raw JSON stays with the caller.
const LABELS = {
 analysis:"War Room analysis", decision_trail:"Decision Trail", decision_replay:"Decision Replay",
 decision_map:"Decision Map", decision_ownership:"Decision Ownership", decision_assurance:"Decision Assurance",
 decision_exposure:"Decision Exposure", delegation_of_authority:"Delegation of Authority",
 evidence_identification:"Evidence Identification", evidence_verification:"Evidence Verification",
 outcome_intelligence:"Reviewed outcomes", reported_outcomes:"Customer-reported outcomes",
 pattern_intelligence:"Pattern Intelligence", governance_report:"Governance Report",
 governance_reporting:"Governance Report", decision_ledger:"Decision Ledger", war_room:"War Room",
 quick_analysis:"Quick Analysis", session:"War Room session", decisions:"Decision Record",
 authorizations:"Agent authorization review", access:"API access",
 lifecycle_status:"Recorded lifecycle status", decision_status:"Recorded decision status",
 executive_summary:"Executive summary", blind_spots:"Blind spots", actions:"Recommended actions",
 consensus:"Areas of agreement", conflicts:"Conflicting perspectives", recommendation:"Recommendation",
 matches_current_inputs:"Matches captured inputs", matches_current_claim:"Matches current claim",
 required_approver_count:"Minimum independent approvers", required_review_count:"Required human recommendations", eligible_designated_count:"Eligible designated reviewers", current_approval_count:"Current approval recommendations", rejection_count:"Rejections", escalation_count:"Escalations", recorded_review_count:"Recorded reviews", supported_claim_count:"Claims with current support",
 claim_count:"Recorded claims", applied_policy_count:"Applicable policies",
 amount_minor:"Amount (minor currency units)", authorization_status:"Authorization status", governance_preflight:"Governance preflight",
 execution_allowed:"Execution allowed", all_satisfied:"Recorded policy requirements satisfied",
 is_active:"Active", source_reference:"Source reference", external_reference:"External reference",
 owner_kind:"Ownership type", app_handoff_status:"Human custody", reported_at:"Reported at", review_status:"Review status",
 version_id:"Decision version ID", version_number:"Decision version", metric_snapshot:"Committed metric at measurement", version_binding:"Version binding", review_scope:"Assessment scope",
 events:"Recorded events", versions:"Recorded versions", links:"Recorded relationships",
 verification:"Recorded verification", policies:"Recorded policies", evaluations:"Recorded evaluations",
 review_required:"Review required", denied:"Denied", not_available:"Not available",
 not_evaluated:"Not evaluated", not_granted:"Not granted", preflight_complete:"Preflight complete",
 no_applicable_policy:"No applicable policy reported", customer_reported_unverified:"Customer-reported, unverified",
 separate_registered_credential_only:"Separate registered credential only",
};
const GROUPS = [
 ["Analysis",["analysis","decision_map"]],
 ["Evidence",["evidence_identification","evidence_verification"]],
 ["Review",["decision_assurance","delegation_of_authority","decision_exposure","decision_ownership","governance_report"]],
 ["Results",["outcome_intelligence","reported_outcomes","pattern_intelligence"]],
 ["History",["decision_trail","decision_replay"]],
];
export const label = key => (Object.hasOwn(LABELS,key)?LABELS[key]:null) || String(key).replace(/[_-]+/g," ").replace(/^./, c=>c.toUpperCase());
const record = x => Boolean(x && typeof x === "object" && !Array.isArray(x));
const list = x => Array.isArray(x) ? x : [];
const text = x => typeof x === "string" && x.trim() ? x : null;
const known = x => x !== null && x !== undefined;
const statusOf = x => text(x?.status);
const states = {
 completed:["Analysis completed","good"], running:["In progress","pending"], queued:["Queued","pending"],
 failed:["Failed","bad"], not_available:["Not available","neutral"], review_required:["Review required","warn"],
 denied:["Denied","bad"], recorded:["Recorded","neutral"], created:["Registered","neutral"],
 ok:["Retrieved","neutral"], preflight_complete:["Preflight complete · not approval","neutral"],
 no_applicable_policy:["No applicable policy · not approval","neutral"],
};
export function recordedStatus(value) {
 return (Object.hasOwn(states,value)?states[value]:null) || [text(value) ? label(value) : "Not reported","neutral"];
}
export function responseSections(payload) {
 if(!record(payload?.sections)) return [];
 return GROUPS.map(([name,keys])=>{
  const sections=keys.filter(key=>Object.hasOwn(payload.sections,key)).map(key=>({key,data:payload.sections[key]}));
  if(name==="Review"&&record(payload.sections.analysis?.governance_preflight))sections.unshift({key:"governance_preflight",data:payload.sections.analysis.governance_preflight});
  return {name,sections};
 }).filter(group=>group.sections.length);
}
export function authorizationState(payload) {
 // Historical and advisory responses never grant execution.
 if(payload?.response_mode==="automatic")return ["Workflow does not grant execution permission","neutral"];
 if(payload?.execution_allowed===false) {
  if(payload.execution_permit?.status==="consumed")return ["Permit consumed · external execution not observed","neutral"];
  if(payload.execution_permit?.status==="issued")return ["Permit issued · consumption required","warn"];
  if(payload.observation_id&&payload.status==="recorded")return payload.verdict==="mismatch"?["Signed source mismatch · execution blocked","bad"]:["Source observation recorded · execution blocked","warn"];
  if(payload.action_verification?.status==="source_mismatch")return ["Execution blocked · signed source mismatch","bad"];
  if(payload.matches_current_inputs===false) return ["Historical inputs · new review required","warn"];
  if(payload.status==="denied"||payload.policy_binding?.gate_status==="denied") return ["Execution denied","bad"];
  if(payload.human_review?.status==="rejected")return ["Execution blocked · human review rejected","bad"];
  if(payload.human_review?.status==="stale"||payload.human_review?.matches_current_inputs===false)return ["Historical human review · new request required","warn"];
  if(payload.human_review?.status==="escalation_required")return ["Execution blocked · escalation required","warn"];
  if(payload.human_review?.status==="required_reviews_recorded")return ["Recommendations recorded · execution blocked","warn"];
  return ["Execution blocked · review required","warn"];
 }
 return ["Execution authorization not established","neutral"];
}
const node = (doc,tag,cls,value) => {
 const item=doc.createElement(tag); if(cls)item.className=cls;
 if(known(value))item.textContent=String(value); return item;
};
function card(parent,title,cls="") {
 const doc=parent.ownerDocument, section=node(doc,"section","dr-card "+cls);
 if(title)section.append(node(doc,"h4","dr-heading",title));
 parent.append(section); return section;
}
function paragraph(parent,value,cls="dr-copy"){
 if(!known(value)||value==="")return;
 parent.append(node(parent.ownerDocument,"p",cls,typeof value==="string"?value:String(value)));
}
function badge(parent,value,tone="neutral"){
 parent.append(node(parent.ownerDocument,"span","dr-badge dr-"+tone,value));
}
function scalar(key,value){
 if(value===null||value===undefined)return "Not recorded";
 if(typeof value==="boolean")return value?"Yes":"No";
 if(typeof value==="number")return String(value);
 if(typeof value==="string"){
  if(/(?:_status|_kind|_classification|_type|_verdict)$/.test(key)||["status","verdict","category","role","gate_status"].includes(key))return label(value);
  return value;
 }
 return "";
}
const META_KEYS=new Set(["id","decision_id","request_id","workspace_id","session_id","authorization_id","claim_digest","binding_digest","schema_version","agent_id"]);
function fields(parent,obj,skip=[]){
 if(!record(obj))return;
 const entries=Object.entries(obj).filter(([k,v])=>!skip.includes(k)&&!record(v)&&!Array.isArray(v));
 if(!entries.length)return;
 const doc=parent.ownerDocument,dl=node(doc,"dl","dr-fields");
 for(const [key,val] of entries){const div=node(doc,"div","dr-field");div.append(node(doc,"dt",null,label(key)),node(doc,"dd",META_KEYS.has(key)?"dr-id":null,scalar(key,val)));dl.append(div);}
 parent.append(dl);
}
function detailsFields(parent,obj,exclude=[]){
 if(!record(obj))return;
 const doc=parent.ownerDocument, detail=node(doc,"details","dr-details");
 detail.append(node(doc,"summary",null,"Recorded details"));
 fields(detail,obj,exclude);
 if(detail.children.length>1)parent.append(detail);
}
function values(parent,items){
 const doc=parent.ownerDocument,ul=node(doc,"ul","dr-list");
 for(const item of items)ul.append(node(doc,"li",null,item));
 parent.append(ul);
}
function itemTitle(item){
 if(!record(item))return null;
 return ["statement","event_type","name","title","claim_code","challenge_text","description","observation","executive_summary","signed_by_name","relationship_type"].map(k=>text(item[k])).find(Boolean)||null;
}
function collections(parent,data,depth=0){
 if(depth>8){paragraph(parent,"Additional nested data is available in JSON.","dr-muted");return;}
 if(Array.isArray(data)){
  if(!data.length){paragraph(parent,"No records returned on this page.","dr-muted");return;}
  if(data.every(x=>typeof x==="string"||typeof x==="number"||typeof x==="boolean"||x===null)){values(parent,data.map(x=>scalar("",x)));return;}
  for(const item of data){
   if(record(item)){
    const c=card(parent,null,"dr-entry");const title=itemTitle(item);
    const status=item.verification_status??item.review_status??item.status;
    if(title)paragraph(c,title,"dr-entry-title");
    if(text(status))badge(c,scalar("status",status));
    if(typeof item.matches_current_claim==="boolean")badge(c,item.matches_current_claim?"Current claim":"Historical claim",item.matches_current_claim?"neutral":"warn");
    if(text(item.version_binding)){
    const state={current_bound_version:"Current bound version",historical_version:"Historical decision version",not_currently_bound:"Version no longer bound",invalid_version:"Invalid or missing decision version",invalid_metric_snapshot:"Metric snapshot mismatch"}[item.version_binding]||"Version binding unavailable";
    badge(c,state,item.version_binding==="current_bound_version"?"neutral":"warn");
   }
   fields(c,item,["statement","name","title","claim_code","challenge_text","description","observation","executive_summary","signed_by_name","event_type","relationship_type"].filter(k=>title&&item[k]===title).concat(text(status)?["status","review_status","verification_status"].filter(k=>item[k]===status):[]).concat(text(item.version_binding)?["version_binding"]:[]));
    for(const [k,v] of Object.entries(item))if(record(v)||Array.isArray(v)){const subsection=card(c,label(k));collections(subsection,v,depth+1);}
   }else if(Array.isArray(item))collections(parent,item,depth+1);else paragraph(parent,scalar("",item));
  }return;
 }
 if(record(data)){
  fields(parent,data);
  for(const [key,value] of Object.entries(data))if(record(value)||Array.isArray(value)){
   const section=card(parent,label(key),key==="events"?"dr-timeline":"");
   collections(section,value,depth+1);
  }
  if(!Object.keys(data).length)paragraph(parent,"No details returned.","dr-muted");
 }else if(known(data))paragraph(parent,scalar("",data));
 else paragraph(parent,"No details returned.","dr-muted");
}
function getSynthesis(payload){
 const result=record(payload?.result)?payload.result:payload;
 return record(result?.synthesis)?result.synthesis:null;
}
function analysis(parent,payload,short=false){
 const result=record(payload?.result)?payload.result:payload;
 const syn=getSynthesis(payload), agents=list(result?.agents);
 if(!syn&&typeof result?.analysis!=="string"&&!agents.length) {
  const status=statusOf(payload);
  paragraph(parent,status==="running"||status==="queued"?"Analysis is not yet complete.":status==="failed"?"Analysis failed.": "No analysis content was returned.","dr-muted");return;
 }
 if(syn){
  if(text(syn.executive_summary))paragraph(card(parent,"Executive summary"),syn.executive_summary);
  if(text(syn.recommendation)){
   const rec=card(parent,"Recommendation","dr-recommendation");paragraph(rec,syn.recommendation);
   paragraph(rec,"AI-generated advice, not execution approval.","dr-muted");
  }
  if(!short)for(const key of ["consensus","conflicts","blind_spots","actions"]){
   if(Array.isArray(syn[key])){
    const c=card(parent,label(key));if(syn[key].length)collections(c,syn[key]);else paragraph(c,"None returned.","dr-muted");
   }
  }
 }
 if(typeof result?.analysis==="string"){const c=card(parent,"Analysis");paragraph(c,result.analysis);paragraph(c,"AI-generated advice, not execution approval.","dr-muted");}
 if(!short&&agents.length){
  const c=card(parent,"Agent perspectives");for(const agent of agents){if(!record(agent))continue;
   const a=card(c,text(agent.name)||text(agent.role)||"Agent","dr-agent");
   if(text(agent.role)&&agent.role!==agent.name)paragraph(a,agent.role,"dr-muted");
   paragraph(a,agent.analysis);
  }
 }
}
function preflight(parent,g){
 if(!record(g))return;
 const c=card(parent,"Governance preflight");
 badge(c,...recordedStatus(g.status));
 paragraph(c,"This is a recorded policy check, not an approval.","dr-muted");
 if(Array.isArray(g.blockers)){
  const b=card(c,"Needs attention",g.blockers.length?"dr-attention":"");
  if(g.blockers.length)for(const blocker of g.blockers){paragraph(b,label(blocker?.code||"review_required"),"dr-entry-title");if(text(blocker?.policy_id))paragraph(b,"Policy: "+blocker.policy_id,"dr-muted");}
  else paragraph(b,"No blockers returned by this preflight. This does not grant authorization.");
 }
 collections(c,Object.fromEntries(Object.entries(g).filter(([key])=>!["status","blockers"].includes(key))));
}
function executionOutcomes(parent,receipts){
 const c=card(parent,"Execution outcomes");
 paragraph(c,"Reports are tied to consumed permits. A signed match is agreement between registered assertions, not independently established external execution.","dr-muted");
 if(!receipts.length){paragraph(c,"No consumed permits returned.","dr-muted");return;}
 for(const item of receipts){
  if(!record(item))continue;
  const r=card(c,null,"dr-entry"),state={not_observed:"External execution not observed",unknown:"Outcome unknown",executor_reported_unverified:"Executor report · unverified",signed_source_only:"Signed source only · executor confirmation missing",matched_signed_reports:"Registered reports agree",disputed:"Conflicting reports · reconciliation required"}[item.reconciliation_status]||"Outcome status unavailable";
  badge(r,state,item.reconciliation_status==="disputed"?"bad":"neutral");
  fields(r,Object.fromEntries(["permit_id","authorization_id","action_digest","consumed_at","reported_outcome","result_digest","executor_report_count","signed_source_count","last_reported_at"].filter(k=>known(item[k])).map(k=>[k,item[k]])));
  const human=item.human_resolution;
  if(item.reconciliation_status==="disputed"&&record(human)&&human.verification_level==="human_determination_only"&&human.execution_allowed===false){
   const h=card(r,"Human outcome review","dr-entry"),status={pending_review:"Awaiting designated reviewers",stale:"Evidence or authority changed",authority_unavailable:"Required authority unavailable",human_disagreement:"Reviewers disagree",human_unresolved:"Outcome left unresolved",human_determination_recorded:"Human determination recorded"}[human.status]||"Review status unavailable";
   badge(h,status,"neutral");
   fields(h,Object.fromEntries(["required_review_count","current_review_count","historical_review_count","determined_outcome","determined_result_digest"].filter(k=>known(human[k])).map(k=>[k,human[k]])));
   paragraph(h,"Machine reports remain disputed. Human determination is not independent proof or execution authorization.","dr-muted");
  }

 }
}
function sectionView(parent,key,payload){
 if(key==="governance_preflight"){preflight(parent,payload);return;}
 const section=card(parent,key==="analysis"&&payload?.analysis_type==="quick_analysis"?"Quick Analysis":label(key));
 if(!record(payload)){paragraph(section,"No usable section data returned.","dr-muted");return;}
 badge(section,...recordedStatus(payload.status));
 if(key==="analysis"){analysis(section,payload);return;}
 if(payload.status!=="ok"&&payload.status!=="recorded"){paragraph(section,"This section did not return a readable record.","dr-muted");return;}
 if(key==="outcome_intelligence")paragraph(section,"Outcome reviews assess a decision version, not each measurement. Historical records remain visible; no execution permission or independent proof is established.","dr-muted");
 if(key==="reported_outcomes")paragraph(section,"Customer reports are unverified and are not reviewed outcome measurements.","dr-muted");
 if(key==="evidence_verification")paragraph(section,"Recorded verification status is not an independent guarantee of source truth.","dr-muted");
 if(key==="decision_map")paragraph(section,"Recorded decision relationships; no inferred connections.","dr-muted");
 if(["decision_assurance","delegation_of_authority","governance_report"].includes(key))paragraph(section,"Recorded governance information, not execution permission or compliance certification.","dr-muted");
 if(Number.isInteger(payload.offset)&&Number.isInteger(payload.limit))paragraph(section,"Page offset "+payload.offset+" · up to "+payload.limit+" records per collection","dr-muted");
 if(key==="outcome_intelligence"&&Array.isArray(payload.data?.execution_outcomes)){
  executionOutcomes(section,payload.data.execution_outcomes);
  collections(section,Object.fromEntries(Object.entries(payload.data).filter(([k])=>k!=="execution_outcomes")));
 }else if(Array.isArray(payload.data)||record(payload.data))collections(section,payload.data);
 else if(Array.isArray(payload.reports))collections(section,payload.reports);
 else collections(section,Object.fromEntries(Object.entries(payload).filter(([k])=>!["status","decision_id","offset","limit","product"].includes(k))));
}
function authorization(parent,payload){
 const c=card(parent,"Action review",payload.status==="denied"||payload.policy_binding?.gate_status==="denied"?"dr-denial":"dr-attention");
 paragraph(c,"This review does not grant execution permission.");
 if(Array.isArray(payload.reason_codes)&&payload.reason_codes.length)values(c,payload.reason_codes.map(label));
 if(record(payload.proposed_action))collections(card(parent,"Proposed action · reported"),payload.proposed_action);
 if(record(payload.policy_binding)){
  const b=payload.policy_binding,sec=card(parent,"Policy and evidence binding");
  if(payload.matches_current_inputs===false)paragraph(sec,"Captured inputs changed or are unavailable. Submit a fresh request; restoring changed inputs does not revive the historical review.","dr-warning");
  else if(payload.matches_current_inputs===true)paragraph(sec,"Captured inputs match at retrieval time. This is not a runtime permit.","dr-muted");
  badge(sec,...recordedStatus(b.gate_status));
  fields(sec,b,["gate_status","binding_digest"]);
  if(list(b.blockers).length)values(card(sec,"Requirements to resolve"),b.blockers.map(x=>label(x?.code||"review_required")));
  detailsFields(sec,{binding_digest:b.binding_digest});
 }
 if(record(payload.action_verification)){
  const v=payload.action_verification,sec=card(parent,"External action source");
  const state={pending_source_observation:"Awaiting signed source observation",source_match_recorded:"Signed source match recorded",source_mismatch:"Signed source disagrees",observation_expired:"Observation expired · fresh request required",stale:"Historical source observation"}[v.status]||"Source status unavailable";
  badge(sec,state,v.status==="source_mismatch"?"bad":"warn");
  paragraph(sec,"A registered source signature attests to the observed action. It is not proof of source truth or execution permission.","dr-muted");
  fields(sec,v,["current_match_count","mismatch_count","recorded_observation_count","matches_current_inputs","execution_allowed","approval_status"]);
 }
 if(record(payload.human_review)){
  const review=payload.human_review,sec=card(parent,"Human review");
  const state={pending_review:"Awaiting designated reviewers",required_reviews_recorded:"Required recommendations recorded",escalation_required:"Escalation required",rejected:"Rejected by human review",denied:"Policy gate denied",stale:"Historical inputs",inactive_credential:"Credential inactive"}[review.status]||"Review status unavailable";
  badge(sec,state,review.status==="rejected"||review.status==="denied"?"bad":"warn");
  paragraph(sec,"Human recommendations are tied to the captured inputs. No execution permission has been granted.","dr-muted");
  if(review.matches_current_inputs===false)paragraph(sec,"Captured inputs changed or are unavailable. Restoring changed inputs does not revive this review; submit a fresh request.","dr-warning");
  fields(sec,review,["status","binding_digest","matches_current_inputs","execution_allowed","approval_status"]);
 }
 if(record(payload.execution_permit)){
  const permit=payload.execution_permit,sec=card(parent,"Execution permit");
  const name={blocked:"Not eligible",ready_to_issue:"Eligible to request a permit",issued:"Issued · awaiting separate executor",stale:"Stale · new request needed",expired:"Expired",revoked:"Revoked",consumed:"Consumed · external result not observed"}[permit.status]||"Status unavailable";
  badge(sec,name,permit.status==="revoked"||permit.status==="expired"||permit.status==="stale"?"warn":"neutral");
  paragraph(sec,"Historical status only. The registered execution server must consume an unexpired permit for the exact action. This view cannot grant or repeat permission.","dr-muted");
  fields(sec,Object.fromEntries(["permit_id","expires_at"].filter(k=>known(permit[k])).map(k=>[k,permit[k]])));
 }
 preflight(parent,payload.governance_preflight);
 detailsFields(parent,payload,["status","execution_allowed"]);
}
function overview(parent,payload,groups){
 if(payload.response_mode==="automatic"&&record(payload.coverage)){
  const c=card(parent,"Included capabilities");
  paragraph(c,list(payload.coverage.included).length+" eligible sections returned. "+list(payload.coverage.not_included).length+" not included under current credential scopes or runtime gates.");
  if(list(payload.coverage.not_included).length){
   const details=node(parent.ownerDocument,"details","dr-details");details.append(node(parent.ownerDocument,"summary",null,"Sections not included"));
   values(details,payload.coverage.not_included.map(label));c.append(details);
  }
  paragraph(c,"Recorded sections may be empty or unavailable. No new analysis is initiated by retrieval.","dr-muted");
 }
 const d=record(payload.decision)?payload.decision:payload;
 if(text(d.description))paragraph(card(parent,"What is this decision about?"),d.description);
 const meta={};for(const k of ["category","owner_kind","source","source_system","external_reference","created_at","decision_status","lifecycle_status","app_handoff_status"])if(known(d[k]))meta[k]=d[k];
 if(Object.keys(meta).length)fields(card(parent,"Decision details"),meta);
 const section=payload.sections?.analysis;
 if(record(section)) {
  const c=card(parent,section.analysis_type==="quick_analysis"?"Quick Analysis summary":"Analysis summary");badge(c,...recordedStatus(section.status));analysis(c,section,true);
  if(record(section.governance_preflight)){
   const g=section.governance_preflight,c=card(parent,"Governance review");badge(c,...recordedStatus(g.status));
   if(Array.isArray(g.blockers))paragraph(c,g.blockers.length?g.blockers.length+" returned requirement(s) need attention. Open Review for details.":"No blockers returned by this preflight. This does not grant authorization.","dr-muted");
  }
 }
 if(groups.length){
  const c=card(parent,"Available sections"),grid=node(parent.ownerDocument,"div","dr-section-grid");
  for(const group of groups)for(const s of group.sections){
   const item=card(grid,label(s.key),"dr-section-tile");badge(item,...recordedStatus(s.data?.status));
  }c.append(grid);
 }
 if(Number.isInteger(payload.offset)&&Number.isInteger(payload.limit))paragraph(parent,"Page offset "+payload.offset+" · up to "+payload.limit+" records per collection. Only selected sections are shown.","dr-muted");
}
export function clearResponse(root){root.replaceChildren();root.hidden=true;delete root.dataset.activeSection;}
export function renderResponse(root,payload,{route="",title,showStatus=true}={}){
 clearResponse(root);if(!record(payload))return;
 root.hidden=false;root.classList.add("decision-response");
 const doc=root.ownerDocument,d=record(payload.decision)?payload.decision:payload;
 const header=node(doc,"div","dr-header");
 const h=node(doc,"h3","dr-title",text(d.title)||title||label(route.replace(/^\/v1\//,"").replaceAll("-","_")||"decisions"));
 header.append(h);
 if(showStatus&&statusOf(payload)&&payload.execution_allowed!==false)badge(header,...recordedStatus(payload.status));
 root.append(header);
 if(text(payload.error)){
  paragraph(card(root,"Request unsuccessful","dr-attention"),label(payload.error));return;
 }
 // Never expose a raw single-use credential or treat a receipt as proof of execution.
 if(payload.permit_id&&["issued","consumed","revoked"].includes(payload.status)){
  const c=card(root,"Execution permit");
  const name={issued:"Issued · separate executor must consume",consumed:"Consumed · external execution not observed",revoked:"Revoked"}[payload.status];
  badge(c,name,payload.status==="revoked"?"warn":"neutral");
  paragraph(c,"Receipt only. Do not execute from this display or use it to retry an operation.","dr-muted");
  fields(c,Object.fromEntries(["permit_id","authorization_id","binding_digest","action_digest","expires_at","consumed_at"].filter(k=>known(payload[k])).map(k=>[k,payload[k]])));
  return;
 }
 if(payload.product==="outcome_intelligence"&&!record(payload.sections)&&record(payload.data)){
  sectionView(root,"outcome_intelligence",payload);return;
 }
 if(Array.isArray(payload.data?.execution_outcomes)&&!record(payload.sections)){
  executionOutcomes(root,payload.data.execution_outcomes);
  const remaining=Object.fromEntries(Object.entries(payload.data).filter(([k])=>k!=="execution_outcomes"));
  if(Object.keys(remaining).length)collections(root,remaining);
  return;
 }
 if(payload.reconciliation_status&&payload.verification_level==="registered_assertions_only"){
  executionOutcomes(root,[payload]);return;
 }
 const isAgent=payload.execution_allowed===false&&payload.response_mode!=="automatic";
 const groups=responseSections(payload);
 const isBundle=record(payload.sections);
 const isAnalysis=Boolean(getSynthesis(payload)||record(payload.result)||typeof payload.analysis==="string"||payload.session_id);
 const ids={};for(const k of ["decision_id","request_id","session_id","retrieved_at"])if(known(payload[k]))ids[k]=payload[k];
 if(Object.keys(ids).length)detailsFields(root,ids);
 if(isBundle||isAnalysis||isAgent||payload.authorization_status==="not_evaluated"){
  const banner=node(doc,"div","dr-notice");badge(banner,...authorizationState(payload));root.append(banner);
 }
 if(isBundle){
  const nav=node(doc,"div","dr-tabs");nav.setAttribute("role","group");nav.setAttribute("aria-label","Decision record sections");
  const content=node(doc,"div","dr-content");const sections=[{name:"Overview",sections:[]},...groups];const buttons=[];
  const select=name=>{
   root.dataset.activeSection=name;content.replaceChildren();
   for(const b of buttons)b.setAttribute("aria-pressed",String(b.textContent===name));
   const group=sections.find(g=>g.name===name);
   if(name==="Overview")overview(content,payload,groups);
   else for(const s of group.sections)sectionView(content,s.key,s.data);
  };
  for(const group of sections){const b=node(doc,"button","dr-tab",group.name);b.type="button";b.addEventListener("click",()=>select(group.name));buttons.push(b);nav.append(b);}
  root.append(nav,content);select("Overview");
 }else if(isAgent&&payload.observation_id&&payload.status==="recorded"){
  const c=card(root,"Signed source observation");
  paragraph(c,payload.verdict==="matched"?"The observed action matches the captured proposal.":"The observed action differs from the captured proposal.");
  paragraph(c,"No execution permission has been granted.","dr-muted");fields(c,payload,["observation_id","authorization_id","verdict","approval_status","execution_allowed"]);
 }else if(isAgent)authorization(root,payload);
 else if(isAnalysis){analysis(root,payload);preflight(root,payload.governance_preflight);}
 else if(Array.isArray(payload.data)||record(payload.data)){
  if(Number.isInteger(payload.offset)&&Number.isInteger(payload.limit))paragraph(root,"Page offset "+payload.offset+" · up to "+payload.limit+" records per collection","dr-muted");
  collections(root,payload.data);
 }else if(Array.isArray(payload.reports)){
  paragraph(root,"Customer-reported outcomes (unverified).","dr-muted");collections(root,payload.reports);
 }else if(payload.review_status==="customer_reported_unverified"){
  paragraph(root,"Outcome recorded as customer-reported, unverified.","dr-muted");fields(root,payload,["status","decision_id","request_id"]);
 }else if(Array.isArray(payload.reviews)&&payload.claim_id){
  paragraph(card(root,"Claim"),payload.statement);paragraph(root,"Separate reviewer credentials do not establish independent source truth or approval.","dr-muted");fields(root,payload,["status","statement","decision_id"]);collections(card(root,"Review history"),payload.reviews);
 }else if(d.title||d.description)overview(root,payload,[]);
 else collections(root,Object.fromEntries(Object.entries(payload).filter(([k])=>!["status","decision_id","request_id","session_id"].includes(k))));
}
