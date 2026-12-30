import { useState } from 'react';
import { Copy, CheckCircle2 } from 'lucide-react';
import { OPERATION_GROUPS, findOperation } from '../../lib/enterpriseApiEndpoints';
import { API_BASE, OPENAPI_URL, PORTAL_URL } from './apiClient';

const code='rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800';

const ERRORS:[string,string][]=[
 ['400 invalid_input / invalid_pagination / invalid_request_id','A field is missing or malformed. For POST /v1/decisions the Idempotency-Key must be a UUID and becomes the decision request identifier.'],
 ['401 unauthorized','The Authorization header is missing, malformed, or the credential was revoked or expired. Format: Bearer pdl_live_… (64 hex characters).'],
 ['404 not_found / decision_not_found / session_not_found','No record for that identifier, or your credential is not authorized for it. For sessions, governed flows require Assurance, Delegation of Authority and Evidence Identification scopes.'],
 ['405 method_not_allowed','The route exists but not for that verb; the Allow header lists supported methods.'],
 ['409 duplicate','The Idempotency-Key was already used for a different request. Use a fresh UUID.'],
 ['413 payload_too_large','Request bodies are limited (8–64 KB by route). Trim the payload.'],
 ['415 unsupported_media_type','POST requests must use Content-Type: application/json.'],
 ['429 capacity_unavailable / quota_exceeded / rate_limited','Monthly quota, concurrent capacity, or per-minute rate exhausted. Honor Retry-After and retry later.'],
 ['502 / 503 upstream_unavailable / unavailable','The service or a required capability flag is temporarily unavailable. Retry with backoff; nothing was executed.'],
];

const AUTH=[`All requests use a bearer key: Authorization: Bearer pdl_live_ followed by 64 hex characters.`,
 `Keys are issued by your Poddle administrator or generated in the developer console (self-service plans). The secret is shown once at issuance and is never retrievable afterwards.`,
 `Every entitlement is checked server-side on each request: capability, monthly quota, per-minute rate, and validity window. The API never relies on client-side checks.`,
 `Never embed keys in frontend code, mobile apps, URLs, or logs. Store them in server-side secret management.`];

const RATE=[`Monthly consumption and per-minute limits are shown on the Usage tab of this dashboard and via GET /v1/access.`,
 `Asynchronous War Room responses return 202 with a Retry-After header (seconds) while processing.`,
 `When a limit is reached the API returns 429 with error codes quota_exceeded, capacity_unavailable, or rate_limited. Back off and retry; do not loop immediately.`];

const LIFECYCLE=[`1. Intake — POST /v1/decisions registers the decision (workflow=register). The Idempotency-Key you choose becomes the request identifier; the response carries the decision_id.`,
 `2. Analysis — workflow=analysis atomically creates the record and enqueues War Room. Poll GET /v1/session?product=war_room&session_id=… until 200.`,
 `3. Evidence — GET /v1/evidence-identification lists claims to verify; GET /v1/evidence-verification loads a claim, POST records an independent reviewer verdict with a dedicated reviewer credential.`,
 `4. Deliberation — War Room sessions attach advisory analysis to the decision; they never approve or commit it.`,
 `5. Authorization — POST /v1/authorizations records an agent action request for governance review. Responses always block execution (denied or review_required).`,
 `6. Decision recording — GET /v1/decisions?view=unified returns the validated unified record; include= selects up to six sections in one call.`,
 `7. Outcome evaluation — POST /v1/outcome-intelligence records customer-reported outcomes (stored as unverified); GET retrieves reported outcomes.`,
 `8. Institutional memory — GET /v1/decision-ledger and /v1/decision-trail expose the searchable record, rationale, and complete audit history.`];

export default function ApiDocs(){
 const [openId,setOpenId]=useState<string|null>('register_decision');
 const [copied,setCopied]=useState<string|null>(null);
 const copy=(text:string,tag:string)=>{void navigator.clipboard?.writeText(text);setCopied(tag);setTimeout(()=>setCopied(null),1500);};
 return <div className="space-y-8">
  <section className="rounded-xl border border-slate-200 bg-white p-5">
   <h3 className="font-semibold text-slate-900">Quickstart</h3>
   <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
    <li>Register on the <a className="text-violet-700 underline" href={PORTAL_URL} target="_blank" rel="noreferrer">developer portal</a> and activate a licence (self-service plans available).</li>
    <li>Generate a scoped API key in the console, or receive one from your administrator. Shown once — store it in server-side secret management.</li>
    <li>Export it as <code className={code}>PODDLE_API_KEY</code> and send your first request: <code className={code}>GET {API_BASE}/v1/access</code>.</li>
    <li>Try the registered decision flow in the Playground tab, then poll asynchronous sessions with GET /v1/session.</li>
   </ol>
  </section>
  <section className="rounded-xl border border-slate-200 bg-white p-5">
   <h3 className="font-semibold text-slate-900">Authentication</h3>
   <ul className="mt-2 space-y-2 text-sm text-slate-700">{AUTH.map(l=><li key={l} className="flex gap-2"><span className="text-slate-400">•</span><span>{l}</span></li>)}</ul>
  </section>
  <section className="rounded-xl border border-slate-200 bg-white p-5">
   <h3 className="font-semibold text-slate-900">Rate limits and quotas</h3>
   <ul className="mt-2 space-y-2 text-sm text-slate-700">{RATE.map(l=><li key={l} className="flex gap-2"><span className="text-slate-400">•</span><span>{l}</span></li>)}</ul>
  </section>
  <section className="rounded-xl border border-slate-200 bg-white p-5">
   <h3 className="font-semibold text-slate-900">Error handling</h3>
   <dl className="mt-2 space-y-2">
    {ERRORS.map(([code_,meaning])=><div key={code_} className="grid gap-0.5 sm:grid-cols-[280px_1fr] sm:gap-4">
     <dt><code className={code}>{code_}</code></dt><dd className="text-sm text-slate-700">{meaning}</dd></div>)}
   </dl>
  </section>
  <section className="rounded-xl border border-slate-200 bg-white p-5">
   <h3 className="font-semibold text-slate-900">The decision lifecycle through the API</h3>
   <ol className="mt-2 space-y-2 text-sm text-slate-700">{LIFECYCLE.map(l=><li key={l} className="flex gap-2"><span className="text-slate-400">•</span><span>{l}</span></li>)}</ol>
  </section>
  <section className="rounded-xl border border-slate-200 bg-white p-5">
   <div className="flex flex-wrap items-center justify-between gap-2">
    <h3 className="font-semibold text-slate-900">Endpoint reference</h3>
    <a className="text-sm text-violet-700 underline" href={OPENAPI_URL} target="_blank" rel="noreferrer">Download OpenAPI JSON</a>
   </div>
   <p className="mt-1 text-sm text-slate-600">Mirrored from the published specification, version 1.0.0, server {API_BASE}.</p>
   <div className="mt-4 space-y-4">
    {OPERATION_GROUPS.map(g=><div key={g.group}>
     <h4 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{g.group}</h4>
     <div className="mt-2 space-y-2">
      {g.ids.map(id=>{const op=findOperation(id);const open=openId===id;
       return <div key={id} className="rounded-lg border border-slate-200">
        <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left" aria-expanded={open} onClick={()=>setOpenId(open?null:id)}>
         <span className="flex items-baseline gap-2 min-w-0"><code className="shrink-0 rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">{op.method}</code><span className="truncate text-sm font-medium text-slate-900">{op.path}</span><span className="hidden truncate text-sm text-slate-500 md:inline">{op.summary}</span></span>
         <span className="text-slate-400 text-xs">{open?'Hide':'Show'}</span>
        </button>
        {open&&<div className="space-y-3 border-t border-slate-100 px-4 py-3">
         <p className="text-sm text-slate-700">{op.description}</p>
         {op.params&&op.params.length>0&&<div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Parameters</p><ul className="mt-1 space-y-1">{op.params.map(p=><li key={p.name} className="text-sm text-slate-700"><code className={code}>{p.name}</code> <span className="text-slate-500">({p.in}{p.required?', required':''}) — {p.description}</span></li>)}</ul></div>}
         {op.method==='POST'&&<div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Request body</p>
          {op.bodyRequired&&op.bodyRequired.length>0?<p className="mt-1 text-sm text-slate-700">Required fields: {op.bodyRequired.map(f=><code key={f} className={code}>{f}</code>)}</p>:<p className="mt-1 text-sm text-slate-700">Fields depend on the route; see the OpenAPI spec for the full schema.</p>}
          {op.bodySample&&<div className="relative mt-2"><button type="button" className="absolute right-2 top-2 rounded-md bg-slate-800/80 p-1 text-slate-200 hover:bg-slate-700" onClick={()=>copy(JSON.stringify(op.bodySample,null,2),'docs-'+id)} aria-label="Copy sample">{copied==='docs-'+id?<CheckCircle2 className="h-3.5 w-3.5"/>:<Copy className="h-3.5 w-3.5"/>}</button><pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">{JSON.stringify(op.bodySample,null,2)}</pre></div>}
         </div>}
        </div>}
       </div>;})}
     </div>
    </div>)}
   </div>
  </section>
 </div>;
}
