import {parseHumanReview} from "./enterprise-human-review-contract.ts";
const id="00000000-0000-4000-8000-000000000001";
const input={action:"record",authorization_id:id,binding_digest:"a".repeat(64),verdict:"approve",rationale:" Reviewed action "};
Deno.test("human-review request only accepts bounded data, never caller identity",()=>{
 const valid=parseHumanReview(input);
 if(valid.action!=="record"||valid.rationale!=="Reviewed action")throw Error("record");
 for(const bad of [{...input,p_actor:id},{...input,reviewer_id:id},{...input,binding_digest:"bad"},{...input,verdict:"execute"},{...input,rationale:" "},{...input,rationale:"a".repeat(2001)},{action:"list",organization_id:"bad"},{action:"list",p_actor:id}]){
  let rejected=false;try{parseHumanReview(bad);}catch{rejected=true;}if(!rejected)throw Error("unsafe input accepted");
 }
 const list=parseHumanReview({action:"list",organization_id:id});if(list.action!=="list"||list.organization_id!==id)throw Error("list");
});
