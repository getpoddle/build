function assertEquals(actual:unknown,expected:unknown){if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("Unexpected outcome review value");}
function assertThrows(fn:()=>unknown){let threw=false;try{fn();}catch{threw=true;}if(!threw)throw Error("Input should have been rejected");}
import { outcomeReviewEnabled,parseOutcomeReview } from "./enterprise-outcome-review-contract.ts";
const permit="91000000-0000-4000-8000-000000000001",receipt="91000000-0000-4000-8000-000000000002";
const input={action:"record",permit_id:permit,review_digest:"a".repeat(64),selected_receipt_id:receipt,rationale:" reviewed ",evidence_reference:" ERP "};
Deno.test("outcome review strict server-owned actor and exact receipt binding",()=>{
 assertEquals(parseOutcomeReview(input),{...input,rationale:"reviewed",evidence_reference:"ERP"});
 assertEquals(parseOutcomeReview({...input,selected_receipt_id:null}),{...input,selected_receipt_id:null,rationale:"reviewed",evidence_reference:"ERP"});
 assertEquals(parseOutcomeReview({action:"list"}),{action:"list",organization_id:null});
 assertEquals(parseOutcomeReview({action:"list",organization_id:permit}),{action:"list",organization_id:permit});
 for(const value of [{...input,actor_id:permit},{...input,selected_receipt_id:"not-an-id"},{...input,review_digest:"a".repeat(63)},{...input,rationale:" "},{...input,evidence_reference:"x".repeat(501)},{action:"list",actor_id:permit}])assertThrows(()=>parseOutcomeReview(value));
});
Deno.test("outcome review gates independently fail closed",()=>{
 const env:Record<string,string>={};
 const get=(k:string):string|undefined=>env[k];
 assertEquals(outcomeReviewEnabled(get),false);
 env.ENTERPRISE_EXECUTION_OUTCOMES_ENABLED="true";assertEquals(outcomeReviewEnabled(get),false);
 env.ENTERPRISE_EXECUTION_OUTCOME_REVIEW_ENABLED="true";assertEquals(outcomeReviewEnabled(get),true);
 env.ENTERPRISE_OUTCOME_INTELLIGENCE_API_ENABLED="false";assertEquals(outcomeReviewEnabled(get),false);
});
