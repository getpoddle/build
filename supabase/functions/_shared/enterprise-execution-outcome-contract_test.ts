import {executionOutcomeMessage,executionOutcomesEnabled,parseExecutionOutcome,verifyExecutionOutcome} from "./enterprise-execution-outcome-contract.ts";
const permit="00000000-0000-4000-8000-000000000001",auth="00000000-0000-4000-8000-000000000002",request="00000000-0000-4000-8000-000000000003",verifier="00000000-0000-4000-8000-000000000004";
const base={permit_id:permit,authorization_id:auth,binding_digest:"a".repeat(64),action_digest:"b".repeat(64),outcome:"succeeded",result_digest:"c".repeat(64),observed_at:"2026-12-20T12:00:00.000Z",source_reference:"ERP result"};
const check=(x:unknown)=>{if(!x)throw Error("Outcome contract assertion failed");};
const hex=(input:ArrayBuffer)=>Array.from(new Uint8Array(input),b=>b.toString(16).padStart(2,"0")).join("");
Deno.test("strict outcome report and independent release gate",()=>{
 check(!executionOutcomesEnabled(()=>undefined));check(executionOutcomesEnabled(k=>k==="ENTERPRISE_EXECUTION_OUTCOMES_ENABLED"?"true":undefined));
 check(parseExecutionOutcome({...base,operation:"report"}).kind==="executor");
 for(const bad of [{...base,operation:"report",signature_hex:"a".repeat(128)},{...base,operation:"observe"},{...base,operation:"report",execution_allowed:true},{...base,operation:"report",outcome:"verified"},{...base,operation:"report",observed_at:"2026-02-31T12:00:00.000Z"}]){let denied=false;try{parseExecutionOutcome(bad);}catch{denied=true;}check(denied);}
});
Deno.test("Ed25519 outcome statement binds source, permit, request, exact action and result",async()=>{
 const keys=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const pub=hex(await crypto.subtle.exportKey("raw",keys.publicKey));
 const i=parseExecutionOutcome({...base,operation:"report"}).input;
 const signature=hex(await crypto.subtle.sign("Ed25519",keys.privateKey,executionOutcomeMessage(verifier,request,i)));
 check(await verifyExecutionOutcome(pub,verifier,request,i,signature));
 for(const changed of [{...i,outcome:"failed" as const},{...i,permit_id:auth},{...i,result_digest:i.action_digest},{...i,action_digest:i.result_digest},{...i,source_reference:"Other"}])check(!await verifyExecutionOutcome(pub,verifier,request,changed,signature));
 check(!await verifyExecutionOutcome(pub,verifier,auth,i,signature));
});
