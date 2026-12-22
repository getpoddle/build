import {boundedProviderBody,createWarRoomRetryBudget} from "./enterprise-api-cost-guard.ts";
function check(v:unknown){if(!v)throw Error("assertion failed");}
function rejected(fn:()=>unknown){let denied=false;try{fn();}catch{denied=true;}check(denied);}
Deno.test("API payload budgets preserve valid input and reject oversized output",()=>{
 const body={messages:[{role:"user",content:"test"}],max_completion_tokens:4096};
 check(JSON.parse(boundedProviderBody("quick",body)).messages[0].content==="test");
 rejected(()=>boundedProviderBody("agent",{...body,max_completion_tokens:4097}));
 rejected(()=>boundedProviderBody("quick",{...body,max_completion_tokens:0}));
 check(JSON.parse(boundedProviderBody("agent_retry",{...body,max_completion_tokens:6144})).max_completion_tokens===6144);
 rejected(()=>boundedProviderBody("synthesis",{...body,messages:[{role:"user",content:"x".repeat(262145)}]}));
 rejected(()=>boundedProviderBody("quick",{...body,messages:[{role:"user",content:"😀".repeat(35000)}]}));
});
Deno.test("only two concurrent agent retries per War Room; budgets isolated",()=>{
 const a=createWarRoomRetryBudget(),b=createWarRoomRetryBudget();check(a());check(a());check(!a());check(!a());check(b());check(b());check(!b());
});
