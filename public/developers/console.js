const el=id=>document.getElementById(id);
const endpoint="https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-developer-console";
const billingEndpoint="https://bggdthmhcanzzuqkztdo.supabase.co/functions/v1/enterprise-developer-billing";
let session=null, challenge=null, registering=true;
const status=message=>{el("status").textContent=message;};
function show(page){for(const id of ["registration","verification","dashboard"])el(id).hidden=id!==page;}
async function call(body,auth=false){
 const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",...(auth&&session?{Authorization:"Bearer "+session}:{})},body:JSON.stringify(body),cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});
 const data=await response.json().catch(()=>({error:"The authentication service returned an invalid response. Please try again or contact support."}));if(!response.ok){if(auth&&response.status===401){session=null;clearSecret();show("registration");}throw Error(data.error||"Request unavailable.");}return data;
}
function mode(register){registering=register;el("company-label").hidden=!register;el("company").required=register;el("register-mode").setAttribute("aria-pressed",String(register));el("signin-mode").setAttribute("aria-pressed",String(!register));status("");}
el("register-mode").onclick=()=>mode(true);el("signin-mode").onclick=()=>mode(false);
// Confirm the authentication controls were initialized; otherwise the HTML keeps a visible loading warning.
status("");
async function busy(button,fn){button.disabled=true;status("Connecting securely…");try{await fn();}catch(e){status(e instanceof Error?e.message:"Request unavailable. Please retry.");}finally{button.disabled=false;}}
el("signup").onsubmit=e=>{e.preventDefault();void busy(el("send"),async()=>{await call({action:"begin",email:el("email").value,...(registering?{company:el("company").value}:{})});status("Check your inbox for a sign-in link. If you have requested several links, wait before trying again.");});};
const match=/^#verify=([0-9a-f]{64})$/.exec(location.hash);
if(match){challenge=match[1];history.replaceState(null,"",location.pathname);show("verification");}
else if(new URLSearchParams(location.search).has("checkout")){history.replaceState(null,"",location.pathname);mode(false);status("Sign in to check your subscription. Access activates only after the payment is confirmed.");}
el("new-link").onclick=()=>{challenge=null;show("registration");status("");};
el("verify").onclick=()=>void busy(el("verify"),async()=>{if(!challenge)return;const data=await call({action:"verify",token:challenge});challenge=null;if(data.status==="registration_required"){show("registration");mode(true);status("Create a developer account first.");return;}if(data.status==="existing_company_contact"){show("registration");status("This email is already a Poddle company contact. Contact support to link access securely.");return;}if(data.status!=="verified"||!data.session)throw Error("Verification unavailable.");session=data.session;await refresh();});
function clearSecret(){el("issued-secret").value="";el("secret-panel").hidden=true;}
el("dismiss-secret").onclick=clearSecret;
async function refresh(){const data=await call({action:"snapshot"},true);el("company-name").textContent=data.company;el("owner-email").textContent=data.email;const products=Array.isArray(data.products)?data.products:[];el("access-state").textContent=products.length?"Licensed features are configured. A securely issued API key is required to send requests.":"Your company is registered. An active API subscription is required before processing begins.";el("sales").hidden=products.length>0;el("products").replaceChildren();for(const product of products){const li=document.createElement("li");li.textContent=product.name+" — "+product.consumed+" / "+product.monthly_limit+" requests this month";el("products").append(li);}if(!products.length){const li=document.createElement("li");li.textContent="No active API capabilities.";el("products").append(li);}el("key-state").textContent=products.length?(data.key_issuance_enabled?"Generate a scoped key for your server.":"Key issuance is not yet available in the console."):"Activate a subscription first.";
 el("issue-key").hidden=!products.length||!data.key_issuance_enabled;el("scopes").replaceChildren();
 for(const p of products){const label=document.createElement("label"),box=document.createElement("input");box.type="checkbox";box.value=p.code;box.name="scope";label.append(box,document.createTextNode(p.name));el("scopes").append(label);}
 el("keys").replaceChildren();for(const key of data.keys||[]){const li=document.createElement("li");li.textContent="Key "+key.id.slice(-8)+" — "+(key.revoked_at?"Revoked":Date.parse(key.expires_at)<=Date.now()?"Expired":"Expires "+new Date(key.expires_at).toLocaleDateString());if(!key.revoked_at){const b=document.createElement("button");b.type="button";b.textContent="Revoke";b.onclick=()=>{if(confirm("Revoke this key immediately?"))void busy(b,async()=>{await call({action:"revoke_key",key_id:key.id},true);clearSecret();await refresh();});};li.append(" ",b);}el("keys").append(li);}
 show("dashboard");await refreshBilling();}
async function billingCall(body){
 const r=await fetch(billingEndpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session},body:JSON.stringify(body),cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});const data=await r.json();if(!r.ok)throw Error(data.error||"Billing unavailable.");return data;
}
function redirectToStripe(url,host){const target=new URL(url);if(target.protocol!=="https:"||target.hostname!==host||target.username||target.password||target.port)throw Error("Invalid billing link.");clearSecret();location.assign(target.href);}
async function refreshBilling(){
 el("billing-panel").hidden=true;el("plans").replaceChildren();el("manage-billing").hidden=true;el("plan-usage").replaceChildren();el("plan-usage").hidden=true;
 try{const data=await billingCall({action:"plans"});el("billing-panel").hidden=false;
 if(data.usage){const u=data.usage;el("plan-usage").hidden=false;for(const [label,used,limit] of [["Governance requests (shared)",u.governance_used,u.governance_limit],["Quick Analysis",u.quick_used,u.quick_limit],["War Room",u.war_used,u.war_limit]]){const li=document.createElement("li");li.textContent=label+" — "+Number(used).toLocaleString()+" / "+Number(limit).toLocaleString()+" this month";el("plan-usage").append(li);}for(const li of el("products").children){li.textContent=li.textContent.split(" — ")[0];}}
 if(data.can_manage){el("billing-state").textContent="Manage payment details or cancel your subscription.";el("manage-billing").hidden=false;return;}
 if(!data.plans?.length){el("billing-state").textContent="No self-service subscriptions are available yet. Contact sales for access.";return;}
 el("billing-state").textContent="Choose a subscription. Payment is securely processed by Stripe.";
 for(const plan of data.plans){const panel=document.createElement("div");panel.className="billing-plan";const name=document.createElement("strong");name.textContent=plan.name;const price=document.createElement("p");price.textContent=new Intl.NumberFormat(undefined,{style:"currency",currency:plan.currency}).format(plan.amount_minor/100)+" / "+plan.interval;const button=document.createElement("button");button.type="button";button.className="primary";button.textContent="Subscribe";button.onclick=()=>void busy(button,async()=>{const r=await billingCall({action:"checkout",plan_id:plan.id});redirectToStripe(r.url,"checkout.stripe.com");});panel.append(name,price);if(plan.commercial_code){const limits=document.createElement("p");limits.textContent=Number(plan.governance_limit).toLocaleString()+" shared governance requests · "+Number(plan.quick_limit).toLocaleString()+" Quick Analyses · "+Number(plan.war_limit).toLocaleString()+" War Room sessions per month";panel.append(limits);}panel.append(button);el("plans").append(panel);}
 }catch{el("billing-panel").hidden=true;}
}
el("manage-billing").onclick=()=>void busy(el("manage-billing"),async()=>{const r=await billingCall({action:"manage"});redirectToStripe(r.url,"billing.stripe.com");});
el("issue-key").onsubmit=e=>{e.preventDefault();if(!el("secret-panel").hidden)return;void busy(el("issue"),async()=>{const products=[...el("scopes").querySelectorAll("input:checked")].map(x=>x.value);if(!products.length){status("Choose at least one feature.");return;}const data=await call({action:"issue_key",products},true);el("issued-secret").value=data.credential;el("secret-panel").hidden=false;await refresh();});};
el("refresh").onclick=()=>void busy(el("refresh"),refresh);
el("signout").onclick=()=>void busy(el("signout"),async()=>{try{await call({action:"signout"},true);}finally{session=null;clearSecret();show("registration");el("company-name").textContent="";el("owner-email").textContent="";el("products").replaceChildren();}});
