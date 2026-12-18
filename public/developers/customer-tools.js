const el=id=>document.getElementById(id);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function api(path,key,options={}){
 const response=await fetch(path,{...options,headers:{Authorization:"Bearer "+key,...options.headers},redirect:"error",cache:"no-store"});
 let data;try{data=await response.json();}catch{throw Error("Invalid server response.");}
 if(!response.ok)throw Error("HTTP "+response.status+" — "+(data.error||"Request unsuccessful"));
 return data;
}
function line(parent,heading,detail){
 const block=document.createElement("article");const h=document.createElement("strong"),p=document.createElement("p");h.textContent=heading;p.textContent=detail;block.append(h,p);parent.append(block);
}
el("access-form").addEventListener("submit",async e=>{
 e.preventDefault();const button=el("access-submit");if(button.disabled)return;
 const key=el("access-key").value.trim();el("access-key").value="";button.disabled=true;
 el("access-products").replaceChildren();el("access-name").textContent="Credential summary";el("access-status").textContent="Checking access…";
 try{const data=await api("/v1/access",key);el("access-name").textContent=data.organization_name||"Organization";
 el("access-status").textContent="Credential expires: "+data.credential_expires_at+" · Month: "+data.usage_month;
 for(const cap of data.capabilities||[])line(el("access-products"),cap.name||cap.code,String(cap.consumed)+" / "+String(cap.monthly_limit)+" requests used; "+String(cap.remaining)+" remaining. "+(cap.runtime_override_permits?"Runtime override permits":"Runtime override disabled"));
 }catch(err){el("access-status").textContent=err.message;}finally{button.disabled=false;}
});
async function outcome(write){
 const submit=el("outcome-submit"),read=el("outcome-read");if(submit.disabled||read.disabled)return;
 const id=el("outcome-decision").value.trim(),key=el("outcome-key").value.trim();
 if(!uuid.test(id)||!key||!el("outcome-consent").checked){el("outcome-status").textContent="Enter a valid decision ID and test credential; authorize usage.";return;}
 const observation=el("outcome-observation").value.trim(),lessons=el("outcome-lessons").value.trim(),reference=el("outcome-reference").value.trim();
 if(write&&!observation){el("outcome-status").textContent="Enter the observed outcome.";return;}
 const reqId=write?crypto.randomUUID():null;
 el("outcome-key").value="";submit.disabled=read.disabled=true;el("outcome-results").replaceChildren();el("outcome-json").textContent="";el("outcome-status").textContent=write?"Recording request "+reqId:"Retrieving reports…";
 try{
 const data=await (write?api("/v1/outcome-intelligence",key,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":reqId},body:JSON.stringify({decision_id:id,observation,...(lessons?{lessons_learned:lessons}:{}),...(reference?{source_reference:reference}:{})})}):api("/v1/outcome-intelligence?view=reported&decision_id="+encodeURIComponent(id),key));
 el("outcome-json").textContent=JSON.stringify(data,null,2);el("outcome-status").textContent=write?"Recorded as customer-reported, unverified. Report ID: "+data.report_id:"Retrieved "+(data.reports?.length||0)+" reports.";
 for(const report of data.reports||[])line(el("outcome-results"),report.reported_at+" · unverified",report.observation+(report.lessons_learned?" — Lessons: "+report.lessons_learned:""));
 }catch(err){el("outcome-status").textContent=err.message+(write?" — retain request ID "+reqId+" and view reports before resubmitting.":"");}
 finally{submit.disabled=read.disabled=false;el("outcome-consent").checked=false;}
}
el("outcome-form").addEventListener("submit",e=>{e.preventDefault();void outcome(true);});
el("outcome-read").addEventListener("click",()=>void outcome(false));
el("access-submit").disabled=el("outcome-submit").disabled=el("outcome-read").disabled=false;

el("bundle-form").addEventListener("submit",async e=>{
 e.preventDefault();const button=el("bundle-submit");if(button.disabled)return;
 const id=el("bundle-decision").value.trim(),key=el("bundle-key").value.trim();
 const selected=Array.from(el("bundle-sections").querySelectorAll("input:checked"),o=>o.value);
 if(!uuid.test(id)||!key||!selected.length||selected.length>6||!el("bundle-consent").checked){el("bundle-status").textContent="Enter a valid decision ID and test credential; choose one to six sections and authorize usage.";return;}
 el("bundle-key").value="";button.disabled=true;el("bundle-title").textContent="Decision record";el("bundle-results").replaceChildren();el("bundle-json").textContent="";el("bundle-status").textContent="Retrieving selected sections…";
 try{
  const q=new URLSearchParams({decision_id:id,include:selected.join(","),offset:el("bundle-offset").value,limit:el("bundle-limit").value});
  const data=await api("/v1/decisions?"+q,key);
  el("bundle-title").textContent=data.decision?.title||"Decision record";
  el("bundle-status").textContent="Retrieved "+Object.keys(data.sections||{}).length+" sections. Not an authorization.";
  for(const [name,section] of Object.entries(data.sections||{})){
   const details=document.createElement("details"),summary=document.createElement("summary"),pre=document.createElement("pre");
   summary.textContent=(Array.from(el("bundle-sections").querySelectorAll("input")).find(o=>o.value===name)?.parentElement?.textContent?.trim()||name)+" · "+section.status;
   pre.textContent=JSON.stringify(section,null,2);details.append(summary,pre);el("bundle-results").append(details);
  }
  el("bundle-json").textContent=JSON.stringify(data,null,2);
 }catch(err){el("bundle-status").textContent=err.message+" — no partial record returned.";}
 finally{button.disabled=false;el("bundle-consent").checked=false;}
});
el("bundle-submit").disabled=false;
