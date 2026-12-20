import {renderResponse} from "./decision-response.mjs?v=6";
// Fabricated example, not a live response. Mirrors the unified API shape.
const decisionId="00000000-0000-4000-8000-000000000001";
const sample={
 status:"ok",decision_id:decisionId,authorization_status:"not_evaluated",offset:0,limit:10,
 decision:{status:"ok",decision_id:decisionId,title:"Should we renew our logistics supplier contract?",description:"Evaluate a proposed annual renewal against delivery performance, cost and operational continuity.",category:"operational",owner_kind:"organization",lifecycle_status:"draft"},
 sections:{
  analysis:{status:"completed",decision_id:decisionId,authorization_status:"not_evaluated",result:{
   synthesis:{executive_summary:"The renewal would preserve operational continuity. The reported performance figures need a source check, and the proposed cost should be compared with alternatives.",
    recommendation:"Proceed to independent review rather than signing now. Request the performance report and confirm the revised commercial terms.",
    consensus:["Continuity matters to operations.","The commercial terms need review."],
    conflicts:["Operational continuity versus the potential savings from retendering."],
    blind_spots:["Supplier performance evidence has not been independently reviewed."],
    actions:["Obtain the supporting report.","Confirm the cost assumptions.","Submit for independent review."]},
   agents:[{name:"Risk Analyst",role:"Risk",analysis:"Obtain the supplier performance records before accepting the claim."},{name:"Finance Analyst",role:"Finance",analysis:"Compare the renewal cost with alternative providers."}]},
   governance_preflight:{status:"review_required",blockers:[{code:"INDEPENDENT_APPROVAL_REQUIRED"},{code:"EVIDENCE_MISSING"}],min_independent_approvers:2,recorded_claim_count:1,supporting_file_count:0,authorization_status:"not_evaluated",advisory_only:true}},
  decision_assurance:{status:"ok",offset:0,limit:10,data:{evaluations:[]}},
  evidence_identification:{status:"ok",offset:0,limit:10,data:{claims:[{claim_code:"C-001",statement:"The supplier met its agreed delivery targets.",claim_type:"factual",evidence_classification:"reported",source_name:"Supplier performance summary",source_reference:"Illustrative reference"}]}},
  evidence_verification:{status:"ok",offset:0,limit:10,data:{verification:[]}},
  reported_outcomes:{status:"ok",offset:0,limit:10,reports:[]},
  decision_trail:{status:"ok",offset:0,limit:10,data:{events:[]}}
 }
};
renderResponse(document.getElementById("preview-response"),sample);
document.getElementById("preview-json").textContent=JSON.stringify(sample,null,2);
