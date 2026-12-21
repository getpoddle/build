import {actionObservationMessage,actionVerificationEnabled,parseActionObservation,parseActionVerifier,verifyActionObservation} from "./enterprise-action-verification-contract.ts";
const auth="00000000-0000-4000-8000-000000000001";
const verifier="00000000-0000-4000-8000-000000000002";
const req="00000000-0000-4000-8000-000000000003";
const other="00000000-0000-4000-8000-000000000004";
const body={authorization_id:auth,binding_digest:"a".repeat(64),observed_at:"2026-12-19T13:00:00.000Z",source_reference:"ERP receipt é",observed_action:{action_code:"erp.purchase_order.create",amount_minor:10000,currency:"EUR",external_reference:"PO-1",action_digest:"b".repeat(64)},signature_hex:"c".repeat(128)};
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
function check(x:unknown,msg:string){if(!x)throw Error(msg);}
Deno.test("registered Ed25519 source verifies only the exact signed action and request",async()=>{
 const parsed=parseActionObservation(body);
 const kp=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const publicKey=hex(await crypto.subtle.exportKey("raw",kp.publicKey));
 const message=actionObservationMessage(verifier,req,parsed.input);
 const signature=hex(await crypto.subtle.sign("Ed25519",kp.privateKey,message));
 check(await verifyActionObservation(publicKey,verifier,req,parsed.input,signature),"valid signature rejected");
 check(!(await verifyActionObservation(publicKey,other,req,parsed.input,signature)),"verifier replay");
 check(!(await verifyActionObservation(publicKey,verifier,other,parsed.input,signature)),"request replay");
 for(const input of [
  {...parsed.input,authorization_id:other},
  {...parsed.input,binding_digest:"d".repeat(64)},
  {...parsed.input,observed_at:"2026-12-19T13:01:00.000Z"},
  {...parsed.input,source_reference:"other source"},
  {...parsed.input,observed_action:{...parsed.input.observed_action,amount_minor:10001}},
  {...parsed.input,observed_action:{...parsed.input.observed_action,currency:"USD"}},
  {...parsed.input,observed_action:{...parsed.input.observed_action,action_digest:"d".repeat(64)}},
  {...parsed.input,observed_action:{...parsed.input.observed_action,external_reference:"PO-2"}},
  {...parsed.input,observed_action:{...parsed.input.observed_action,action_code:"erp.purchase_order.cancel"}}
 ]) check(!(await verifyActionObservation(publicKey,verifier,req,input,signature)),"tampered signed observation accepted");
 const otherKey=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 check(!(await verifyActionObservation(hex(await crypto.subtle.exportKey("raw",otherKey.publicKey)),verifier,req,parsed.input,signature)),"wrong key accepted");
 check(!(await verifyActionObservation(publicKey,verifier,req,parsed.input,"0".repeat(128))),"forged signature accepted");
 // Fixed ordering and Unicode syntax: independent connectors can reproduce it.
 check(new TextDecoder().decode(message)===JSON.stringify(["poddle.action_observation.v1",verifier,req,auth,body.binding_digest,body.observed_at,body.source_reference,"erp.purchase_order.create",10000,"EUR","PO-1",body.observed_action.action_digest]),"message encoding changed");
});
Deno.test("contract rejects invalid inputs, caller identity, invalid dates and extra fields",()=>{
 for(const bad of [{...body,verifier_id:verifier},{...body,signature_hex:"invalid"},{...body,observed_at:"2026-02-31T12:00:00.000Z"},{...body,source_reference:" "},{...body,observed_action:{...body.observed_action,amount_minor:0.1}},{...body,observed_action:{...body.observed_action,extra:true}}]){
  let rejected=false;try{parseActionObservation(bad);}catch{rejected=true;}check(rejected,"invalid body accepted");
 }
 for(const bad of [{name:"Source",authority_reference:"DOC",public_key_hex:"0".repeat(64)},{name:"Source",authority_reference:"DOC",public_key_hex:"a".repeat(64),private_key:"secret"}]){
  let rejected=false;try{parseActionVerifier(bad);}catch{rejected=true;}check(rejected,"invalid registration accepted");
 }
 check(!actionVerificationEnabled(()=>undefined),"flag must default off");
 check(!actionVerificationEnabled(k=>k==="ENTERPRISE_AGENT_ACTION_VERIFICATION_ENABLED"?"true":undefined),"prerequisite flags missing");
 check(actionVerificationEnabled(()=>"true"),"all flags enabled");
});
