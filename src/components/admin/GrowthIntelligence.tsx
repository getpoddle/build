import SearchConsoleReport from './SearchConsoleReport';
import { useState, useEffect, useCallback } from 'react';
import AIVisibility from './AIVisibility';
import { supabase } from '../../lib/supabase';

const expected = ["https://poddleme.com/","https://poddleme.com/about","https://poddleme.com/contact","https://poddleme.com/terms","https://poddleme.com/privacy","https://poddleme.com/subprocessors","https://poddleme.com/team","https://poddleme.com/advisory","https://poddleme.com/pricing","https://poddleme.com/decision-governance","https://poddleme.com/ai-accountability","https://poddleme.com/decision-intelligence","https://poddleme.com/decision-trail","https://poddleme.com/decision-assurance","https://poddleme.com/delegation-of-authority","https://poddleme.com/evidence-verification","https://poddleme.com/human-authorization","https://poddleme.com/enterprise","https://poddleme.com/knowledge","https://poddleme.com/knowledge/what-is-decision-governance","https://poddleme.com/knowledge/ai-governance-vs-decision-governance","https://poddleme.com/knowledge/enterprise-ai-accountability","https://poddleme.com/knowledge/decision-audit-trails","https://poddleme.com/knowledge/delegation-of-authority-guide","https://poddleme.com/knowledge/human-authorization-of-ai-decisions","https://poddleme.com/knowledge/decision-governance-framework","https://poddleme.com/knowledge/glossary","https://poddleme.com/risk-compliance","https://poddleme.com/ai-transformation","https://poddleme.com/finance-decisions","https://poddleme.com/procurement-decisions","https://poddleme.com/executive-decisions","https://poddleme.com/knowledge/decision-governance-software-buyers-guide","https://poddleme.com/knowledge/decision-automation-vs-human-authorization","https://poddleme.com/research"];
const metrics = ['Search impressions','Organic clicks','Indexed pages','Referring domains','Confirmed demo bookings','Organic qualified enquiries'] as const;
type Metric = typeof metrics[number];
type Live = { urls: string[]; llms: boolean };
const root = 'https://poddleme.com';

export default function GrowthIntelligence() {
  const [live,setLive] = useState<Live | null>(null);
  const [counts,setCounts] = useState<{total:number|null; qualified:number|null}>({total:null,qualified:null});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [manual,setManual] = useState<Partial<Record<Metric,string>>>({});
  const refresh = useCallback(async () => {
    setBusy(true);setError('');setLive(null);setCounts({total:null,qualified:null});
    const results = await Promise.allSettled([
      (async()=>{const [s,l]=await Promise.all([fetch(root+'/sitemap.xml',{cache:'no-store',signal:AbortSignal.timeout(15000)}),fetch(root+'/llms.txt',{cache:'no-store',signal:AbortSignal.timeout(15000)})]);if(!s.ok)throw Error('Sitemap unavailable');const doc=new DOMParser().parseFromString(await s.text(),'application/xml');if(doc.querySelector('parsererror')||doc.documentElement.localName!=='urlset')throw Error('Invalid sitemap XML');const urls=Array.from(doc.getElementsByTagNameNS('*','loc')).map(n=>n.textContent?.trim()||'');return {urls,llms:l.ok&&(await l.text()).startsWith('# Poddle AI')};})(),
      (async()=>{const since=new Date(Date.now()-28*86400000).toISOString();const [a,b]=await Promise.all([supabase.from('enterprise_enquiries').select('id',{count:'exact',head:true}).gte('created_at',since),supabase.from('enterprise_enquiries').select('id',{count:'exact',head:true}).gte('created_at',since).in('status',['qualified','demo_scheduled','pilot','proposal_sent','negotiation','closed_won'])]);return {total:a.error?null:a.count,qualified:b.error?null:b.count};})()
    ]);
    if(results[0].status==='fulfilled')setLive(results[0].value);else setError('Live sitemap check unavailable. Check production deployment or browser access.');
    if(results[1].status==='fulfilled')setCounts(results[1].value);
    setBusy(false);
  },[]);
  useEffect(()=>{void refresh();},[refresh]);
  const missing=expected.filter(u=>!live?.urls.includes(u));
  const card=(label:string,value:string|number|null)=><div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value??'Unavailable'}</p></div>;
  const clicks=manual['Organic clicks'];const impressions=manual['Search impressions'];
  const ctr=clicks!==undefined&&clicks!==''&&impressions&&Number(impressions)>0?(100*Number(clicks)/Number(impressions)).toFixed(2)+'%':'Unavailable';
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-slate-900">SEO & Growth Intelligence</h2><p className="text-sm text-slate-500">Public discovery, search performance and enterprise demand</p></div><button disabled={busy} onClick={()=>void refresh()} className="rounded-lg border px-4 py-2">{busy?'Refreshing…':'Refresh live data'}</button></div>
    {error&&<p role="alert" className="text-sm text-amber-800">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{card('Expected public URLs',expected.length)}{card('Live sitemap URLs',live?.urls.length??null)}{card('Enterprise enquiries · 28 days',counts.total)}{card('Currently qualified or later · 28-day cohort',counts.qualified)}</div>
    <p className="text-xs text-slate-500">Enquiry counts include all acquisition sources. They are not organic attribution or confirmed demo bookings.</p>
    <section className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Search performance · last 28 days</h3><p className="text-sm text-slate-500 mb-4">Manual snapshot from Search Console, backlink reports and Calendly. Values are not saved or synced; blank means unavailable.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{metrics.map(m=><label key={m} className="text-sm text-slate-700">{m}<input type="number" min="0" step="1" value={manual[m]??''} onChange={e=>{const v=e.target.value;if(v===''||Number.isSafeInteger(Number(v))&&Number(v)>=0)setManual(old=>({...old,[m]:v}));}} placeholder="Unavailable" className="mt-1 block w-full rounded-lg border p-2"/></label>)}</div><p className="mt-4 text-sm">Organic CTR: <strong>{ctr}</strong></p><div className="mt-4 flex flex-wrap gap-4 text-sm text-blue-700"><a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Google Search Console</a><a href="https://calendly.com" target="_blank" rel="noreferrer">Calendly</a><a href="https://www.bing.com/webmasters/" target="_blank" rel="noreferrer">Bing Webmaster Tools</a></div></section>
    <section className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Public page inventory</h3><p className="text-sm text-slate-500">Sitemap presence is not indexing. llms.txt: {live?(live.llms?'Available':'Not verified'):'Unavailable'}. {live?missing.length+' expected URLs missing.':''}</p><div className="mt-3 max-h-96 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">Public page</th><th className="p-2">Live sitemap</th></tr></thead><tbody>{expected.map(u=><tr key={u} className="border-t"><td className="p-2"><a className="text-blue-700 break-all" href={u} target="_blank" rel="noreferrer">{new URL(u).pathname}</a></td><td className="p-2">{live?(live.urls.includes(u)?'Present':'Missing'):'Unknown'}</td></tr>)}</tbody></table></div></section>
    <SearchConsoleReport />
    <AIVisibility />
    <section className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Research & external authority</h3><p className="text-sm text-slate-600">Eight working papers planned; publication requires editorial approval. Directory acceptance and backlinks are not automatically verified.</p><a className="text-blue-700 text-sm" href="/research" target="_blank" rel="noreferrer">Open Poddle Research</a></section>
  </div>;
}
