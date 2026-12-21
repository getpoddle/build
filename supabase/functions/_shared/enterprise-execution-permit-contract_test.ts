import {executionPermitsEnabled,generatePermitToken,hashPermitToken,isPositiveConsumeReceipt,parseExecutionPermit} from "./enterprise-execution-permit-contract.ts";
const id="00000000-0000-4000-8000-000000000001",auth="00000000-0000-4000-8000-000000000002",digest="a".repeat(64),actionDigest="b".repeat(64);
const action={action_code:"erp.purchase_order.create",amount_minor:10000,currency:"EUR",external_reference:"PO-1",action_digest:actionDigest};
const consume={operation:"consume",permit_id:id,permit_token:"pdl_exec_"+"c".repeat(64),binding_digest:digest,action};
function check(x:unknown,m:string){if(!x)throw Error(m);}
Deno.test("runtime permits require every feature flag and strict operation shapes",()=>{
 check(!executionPermitsEnabled(()=>undefined),"default release off");
 check(!executionPermitsEnabled(k=>k==="ENTERPRISE_AGENT_HUMAN_REVIEW_ENABLED"?undefined:"true"),"missing human review");
 check(executionPermitsEnabled(()=>"true"),"all flags");
 check(parseExecutionPermit({operation:"issue",authorization_id:auth,binding_digest:digest}).operation==="issue","issue");
 check(parseExecutionPermit({operation:"revoke",permit_id:id}).operation==="revoke","revoke");
 for(const bad of [{...consume,executor_id:id},{...consume,permit_token:"not-a-token"},{...consume,action:{...action,external_reference:" PO-1 "}},{...consume,action:{...action,amount_minor:1.5}},{...consume,action:{...action,extra:true}},{operation:"issue",authorization_id:auth,binding_digest:digest,execution_allowed:true}]){
  let rejected=false;try{parseExecutionPermit(bad);}catch{rejected=true;}check(rejected,"invalid input accepted");
 }
});
Deno.test("only an unexpired exact consume receipt is positive, never issuance or recovery",()=>{
 const i=parseExecutionPermit(consume);if(i.operation!=="consume")throw Error("wrong operation");
 const now=Date.now(),good={status:"consumed",permit_id:id,authorization_id:auth,binding_digest:digest,action_digest:actionDigest,execution_allowed:true,execution_status:"not_observed",consumed_at:new Date(now-1).toISOString(),expires_at:new Date(now+10000).toISOString()};
 check(isPositiveConsumeReceipt(good,i,now),"valid receipt rejected");
 for(const bad of [{...good,status:"issued"},{...good,execution_allowed:false},{...good,execution_status:"executed"},{...good,permit_id:auth},{...good,binding_digest:actionDigest},{...good,action_digest:digest},{...good,expires_at:new Date(now-1).toISOString()},{...good,expires_at:new Date(now+31000).toISOString()}])check(!isPositiveConsumeReceipt(bad,i,now),"unsafe positive receipt");
});
Deno.test("permit tokens are high entropy and digest-only storage is compatible",async()=>{
 const a=await generatePermitToken(),b=await generatePermitToken();
 check(/^pdl_exec_[0-9a-f]{64}$/.test(a.token)&&a.token!==b.token,"invalid token entropy/shape");
 check(/^[0-9a-f]{64}$/.test(a.digest)&&a.digest===await hashPermitToken(a.token)&&a.digest!==b.digest,"digest mismatch");
});
