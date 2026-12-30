import { CheckCircle2, MinusCircle, Lock } from 'lucide-react';
import { CUSTOMER_SUITES } from '../../lib/enterpriseApiEndpoints';
import { findOperation } from '../../lib/enterpriseApiEndpoints';

type Props={availableCodes:readonly string[]};

export default function CapabilityCatalogue({availableCodes}:Props){
 const available=new Set(availableCodes);
 return <div className="space-y-8">
  {CUSTOMER_SUITES.map(suite=><section key={suite.id} aria-labelledby={'suite-'+suite.id}>
   <h3 id={'suite-'+suite.id} className="text-lg font-semibold text-slate-900">{suite.name}</h3>
   <div className="mt-3 grid gap-3 lg:grid-cols-2">
    {suite.items.map(item=>{
     const licensed=item.licenceCodes.some(c=>available.has(c));
     const callable=item.operationIds.length>0;
     const state=licensed&&callable?{tone:'bg-emerald-50 text-emerald-800 border-emerald-200',label:'Available',Icon:CheckCircle2}
      :callable?{tone:'bg-slate-50 text-slate-700 border-slate-200',label:'Not in your licence',Icon:Lock}
      :{tone:'bg-slate-50 text-slate-600 border-slate-200',label:'In-app only',Icon:MinusCircle};
     return <article key={item.name} className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
       <h4 className="font-medium text-slate-900">{item.name}</h4>
       <span className={'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium '+state.tone}>
        <state.Icon className="h-3.5 w-3.5" aria-hidden="true"/>{state.label}
       </span>
      </div>
      <p className="mt-1 text-sm text-slate-600">{item.purpose}</p>
      {item.appOnly&&<p className="mt-2 text-xs text-slate-500">{item.appOnly}</p>}
      {callable&&<ul className="mt-3 space-y-1">
       {item.operationIds.map(id=>{const op=findOperation(id);
        return <li key={id} className="flex flex-wrap items-baseline gap-x-2 text-xs">
         <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">{op.method} {op.path}</code>
         <span className="text-slate-500">{op.summary}</span>
        </li>;})}
      </ul>}
      {item.licenceCodes.length>0&&<p className="mt-2 text-xs text-slate-500">Requires: {item.licenceCodes.join(', ')}</p>}
     </article>;})}
   </div>
  </section>)}
 </div>;
}
