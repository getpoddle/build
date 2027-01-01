import { pathToFileURL } from "node:url";
import { runDecisionWorkflow } from "../public/developers/workflow-client.mjs";

const ORIGIN = "https://api.poddleme.com";
const KEY_PATTERN = /^pdl_live_[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ensure(condition, message) { if (!condition) throw new Error(message); }
function jsonType(response) {
 return /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") || "");
}

// Credentials are never placed in URLs, arguments, or logs. No redirects on
// authenticated requests; only the fixed first-party API origin is permitted.
export async function checkEnterpriseApi({ authenticated=false, unifiedTest=false, recover=null, key, confirmedTestAccount=false, fetcher=fetch, sleep, log=console.log }={}) {
 ensure(!unifiedTest || (authenticated && confirmedTestAccount && !recover),
  "Unified submission requires --authenticated, --unified-test and PODDLE_CONFIRM_TEST_ACCOUNT=1; do not combine with recovery.");
 ensure(!recover || (authenticated && UUID.test(recover)), "Recovery requires --authenticated and a valid request UUID.");
 ensure(!authenticated || KEY_PATTERN.test(key || ""), "Set a valid PODDLE_API_KEY in your local shell.");
 const results=[];
 function pass(label) { results.push(label); log("PASS " + label); }
 async function request(path, options={}) {
  const url = new URL(path, ORIGIN);
  ensure(url.origin === ORIGIN && !url.username && !url.password, "Unexpected API destination.");
  return fetcher(url.href,{...options,redirect:"error",cache:"no-store",signal:options.signal || AbortSignal.timeout(60000)});
 }
 const root=await fetcher(ORIGIN+"/",{method:"GET",redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(15000)});
 ensure([301,302,307,308].includes(root.status), "API root redirect not deployed (HTTP "+root.status+").");
 const destination=new URL(root.headers.get("location")||"",ORIGIN);
 ensure(destination.origin===ORIGIN && destination.pathname==="/developers/", "Unexpected API root redirect destination.");
 pass("API root redirects to the developer portal");
 const docs=await request("/developers/openapi.json");
 ensure(docs.ok && jsonType(docs), "OpenAPI document unavailable (HTTP "+docs.status+").");
 const spec=await docs.json();
 ensure(spec.servers?.some(s=>s.url===ORIGIN) && spec.paths?.["/v1/access"]?.get && spec.paths?.["/v1/decisions"]?.post, "OpenAPI contract missing expected operations.");
 pass("Published OpenAPI contract");
 const unauthorized=await request("/v1/access");
 ensure(unauthorized.status===401 && jsonType(unauthorized) && (await unauthorized.json()).error==="unauthorized", "Missing-key rejection failed.");
 pass("Missing-key rejection");
 const preflight=await request("/v1/decisions",{method:"OPTIONS",headers:{
  Origin:"https://poddleme.com","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type, idempotency-key"
 }});
 ensure(preflight.status===204 && preflight.headers.get("access-control-allow-origin")==="https://poddleme.com" &&
  /authorization/i.test(preflight.headers.get("access-control-allow-headers")||"") &&
  /POST/.test(preflight.headers.get("access-control-allow-methods")||"") &&
  !preflight.headers.has("access-control-allow-credentials"),"First-party browser preflight failed (HTTP "+preflight.status+").");
 pass("First-party browser preflight");
 if (!authenticated) { log("SKIP authenticated checks (no credential used)."); return results; }
 const access=await request("/v1/access",{headers:{Authorization:"Bearer "+key}});
 ensure(access.status===200 && jsonType(access), "Authenticated access failed (HTTP "+access.status+").");
 const profile=await access.json();
 ensure(profile?.status==="ok" && Array.isArray(profile.capabilities), "Unexpected authenticated access response.");
 pass("Authenticated access and licence snapshot");
 // Do not display organization identifiers, usage data, secrets, or raw responses.
 if (!unifiedTest && !recover) { log("SKIP AI workflow (no decision created)."); return results; }
 const requestId=recover || crypto.randomUUID();
 log("Recovery request ID: "+requestId);
 const outcome=await runDecisionWorkflow({key,requestId,automatic:true,
  ...(unifiedTest ? {input:{title:"Synthetic enterprise API smoke test",description:"Compare two fictional meeting scheduling options. This is a technical test only; do not authorize any action.",category:"other",workflow:"unified"}} : {}),
  ...(sleep ? {sleep} : {}),maxChecks:12,
  fetcher:async(path,options)=>request(path,options),
  onUpdate:()=>{}
 });
 ensure(outcome.status!=="running","Workflow is still running; recover using the printed request ID. Do not resubmit.");
 ensure(outcome.status==="ok" && outcome.analysis_status==="completed" &&
  outcome.execution_allowed===false && outcome.authorization_status==="not_evaluated" &&
  outcome.sections?.analysis,"Unified workflow did not return completed advisory analysis.");
 pass("Unified decision workflow completed with advisory analysis and no execution authorization");
 return results;
}

function parseArgs(args) {
 const known=new Set(["--authenticated","--unified-test","--recover","--help"]);
 ensure(args.every(x=>known.has(x)) && new Set(args).size===args.length,"Unknown or repeated command option.");
 return { authenticated:args.includes("--authenticated"),unifiedTest:args.includes("--unified-test"),
  recover:args.includes("--recover") ? (process.env.PODDLE_REQUEST_ID||"invalid") : null,
  help:args.includes("--help") };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 try{
  const args=parseArgs(process.argv.slice(2));
  if(args.help) console.log("Usage: node scripts/check-enterprise-api-live.mjs [--authenticated] [--unified-test | --recover]");
  else await checkEnterpriseApi({...args,key:process.env.PODDLE_API_KEY,confirmedTestAccount:process.env.PODDLE_CONFIRM_TEST_ACCOUNT==="1"});
 }catch(e){
  // Use only our controlled messages. Native fetch/JSON errors may contain
  // URLs or service content, so don't dump stack traces or arbitrary errors.
  const allowed=/^(Unknown or repeated|Unified submission requires|Recovery requires|Set a valid|Unexpected API destination|API root redirect not deployed|Unexpected API root redirect destination|OpenAPI document unavailable|OpenAPI contract missing|Missing-key rejection failed|First-party browser preflight failed|Authenticated access failed|Unexpected authenticated access response|Workflow is still running|Unified workflow did not return)/;
  console.error("FAIL "+(e instanceof Error && allowed.test(e.message)?e.message:"Request failed or outcome unknown. Review gateway status; recover using the request ID if printed."));
  process.exitCode=1;
 }
}
