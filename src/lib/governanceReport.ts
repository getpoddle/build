import { jsPDF } from 'jspdf';
import type { Dashboard, Pattern } from '../pages/GovernanceDashboardPage';

export function buildGovernanceReportPdf(org:string, from:string|null, d:Dashboard, p:Pattern):{doc:jsPDF;filename:string} {
 const doc=new jsPDF({unit:'mm',format:'a4'}); let y=24;
 const clean=(s:string)=>s.replace(/[‘’]/g,"'").replace(/[–—]/g,'-').replace(/…/g,'...').replace(/[^\x20-\x7e]/g,'?');
 const fmt=(v:number|null|undefined,s='')=>v==null?'Not available':Number(v).toLocaleString('en-US',{maximumFractionDigits:2})+s;
 const label=(s:string)=>s.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
 const rgb=(hex:string)=>{const n=parseInt(hex.slice(1),16);return [(n>>16)&255,(n>>8)&255,n&255] as [number,number,number];};
 const PALETTE=['#0d9488','#0284c7','#f59e0b','#ef4444','#64748b','#10b981','#ec4899'];
 const SEV_COLOR:Record<string,string>={critical:'#dc2626',high:'#f59e0b',medium:'#b8860b',low:'#94a3b8'};
 const EV_COLOR:Record<string,string>={verified:'#16a34a',not_verified:'#94a3b8',pending:'#d97706',other_or_unknown:'#64748b'};
 function page(){doc.addPage();y=24;}
 function space(h:number){if(y+h>275)page();}
 function text(s:string,size=10,bold=false){doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(30,41,59);const lines=doc.splitTextToSize(clean(s),174) as string[];for(const line of lines){space(5);doc.text(line,18,y);y+=size*.43+1;}y+=2;}
 function heading(s:string,extra=0){space(22+extra);y+=4;doc.setDrawColor(13,148,136);doc.line(18,y,192,y);y+=7;text(s,15,true);}
 function metric(k:string,v:number|null|undefined,s=''){text(`${k}: ${fmt(v,s)}`);}
 function rows<T>(items:T[],render:(x:T)=>string){if(!items.length)text('No recorded observations.');else items.forEach(x=>text(render(x)));}
 function bars(items:{name:string,value:number|null}[],max:number){for(const r of items){space(17);text(`${r.name}: ${fmt(r.value)}`,10,true);if(r.value!==null){doc.setFillColor(...rgb('#e2e8f0'));doc.rect(18,y,174,3,'F');doc.setFillColor(...rgb('#0d9488'));doc.rect(18,y,174*Math.max(0,Math.min(1,r.value/max)),3,'F');}y+=7;}y+=3;}
 function kpiCards(items:{label:string;value:string}[]){const w=57,h=17,gap=1.5;for(let i=0;i<items.length;i+=3){space(h+3);const rowItems=items.slice(i,i+3);rowItems.forEach((it,j)=>{const x=18+j*(w+gap);doc.setFillColor(...rgb('#f8fafc'));doc.setDrawColor(...rgb('#cbd5e1'));doc.setLineWidth(0.3);doc.roundedRect(x,y,w,h,1.5,1.5,'FD');doc.setFont('helvetica','bold');doc.setFontSize(13);doc.setTextColor(15,23,42);doc.text(clean(it.value),x+4,y+8);doc.setFont('helvetica','normal');doc.setFontSize(6.5);doc.setTextColor(100,116,139);const lls=doc.splitTextToSize(clean(it.label),w-8) as string[];doc.text(lls[0]??'',x+4,y+13.5);});y+=h+3;}}
 function donut(items:{name:string;value:number;color:string}[],title:string){const data=items.filter(r=>r.value>0);space(52);doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(30,41,59);doc.text(clean(title),18,y);y+=5;if(!data.length){doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor(100,116,139);doc.text('No records in this selection.',18,y);y+=7;return;}const total=data.reduce((s,r)=>s+r.value,0);const cx=40,cy=y+22,R=15,ring=5;let a0=-Math.PI/2;
  for(const r of data){const span=(r.value/total)*2*Math.PI;const steps=Math.max(2,Math.ceil(span/0.1));doc.setDrawColor(...rgb(r.color));doc.setLineWidth(ring);doc.setLineCap('butt');for(let s2=0;s2<steps;s2++){const a1=a0+span*s2/steps,a2=a0+span*(s2+1)/steps;doc.line(cx+Math.cos(a1)*R,cy+Math.sin(a1)*R,cx+Math.cos(a2)*R,cy+Math.sin(a2)*R);}a0+=span;}
  doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(15,23,42);doc.text(String(total),cx,cy+1,{align:'center'});doc.setFont('helvetica','normal');doc.setFontSize(5.5);doc.setTextColor(100,116,139);doc.text('total',cx,cy+5,{align:'center'});
  let ly=cy-12;const lx=68;for(const r of data){doc.setFillColor(...rgb(r.color));doc.rect(lx,ly-2.2,3,3,'F');doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(71,85,105);doc.text(clean(r.name),lx+5.5,ly);doc.setFont('helvetica','bold');doc.setTextColor(15,23,42);doc.text(`${r.value} (${((r.value/total)*100).toFixed(0)}%)`,168,ly,{align:'right'});ly+=6;}
  y=Math.max(cy+R+ring/2,ly-6)+4;}
 function distChart(items:{name:string;value:number}[],title:string){const data=items.filter(r=>r.value>0);space(9*Math.max(1,data.length)+14);doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(30,41,59);doc.text(clean(title),18,y);y+=5;if(!data.length){doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor(100,116,139);doc.text('No records in this selection.',18,y);y+=7;return;}const total=data.reduce((s,r)=>s+r.value,0);const maxV=Math.max(...data.map(r=>r.value),1);
  data.forEach((r,i)=>{const c=PALETTE[i%PALETTE.length];doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(71,85,105);const pct=((r.value/total)*100).toFixed(0);doc.text(clean(`${r.name}: ${r.value} (${pct}%)`),18,y);y+=3.8;doc.setFillColor(...rgb(c));doc.rect(18,y,174*(r.value/maxV),2.4,'F');y+=5.2;});y+=3;}
 const AXIS={l:26,r:190,t:0,b:24};
 function chartAxes(h:number,title:string,maxV:number,unit='%'){space(h+16);doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(30,41,59);doc.text(clean(title),18,y);y+=4;doc.setFont('helvetica','normal');doc.setFontSize(7);
  const yTop=y+AXIS.t,yBot=y+h-AXIS.b;const yv=(v:number)=>yBot-(v/maxV)*(yBot-yTop);
  [0,.5,1].forEach(t=>{const v=maxV*t;doc.setDrawColor(...rgb('#e2e8f0'));doc.setLineWidth(0.2);doc.line(AXIS.l,yv(v),AXIS.r,yv(v));doc.setTextColor(100,116,139);doc.text(doc.splitTextToSize(`${Number(v.toFixed(1))}${unit}`,20)[0],AXIS.l-2,yv(v)+1,{align:'right'});});
  return {yv,yBot};}
 function lineChart(items:{month:string;value:number|null}[],title:string,unit='%',h=44){const sorted=[...items].sort((a,b)=>a.month.localeCompare(b.month));const pts=sorted.filter(r=>r.value!=null) as {month:string;value:number}[];if(!pts.length){text(`${title}: No recorded observations.`);return;}const maxV=unit==='%'?100:Math.max(1,...pts.map(r=>r.value));const{yv,yBot}=chartAxes(h,title,maxV,unit);const n=sorted.length;const xv=(i:number)=>AXIS.l+((AXIS.r-AXIS.l)*(i+.5))/n;
  doc.setDrawColor(...rgb('#0d9488'));doc.setLineWidth(0.8);let prev:null|{x:number;yy:number}=null;
  sorted.forEach((r,i)=>{if(r.value==null){prev=null;return;}const px=xv(i),py=yv(r.value);if(prev&&Number(r.month.slice(0,4))*12+Number(r.month.slice(5,7))-Number(sorted[i-1].month.slice(0,4))*12-Number(sorted[i-1].month.slice(5,7))===1){doc.line(prev.x,prev.yy,px,py);}prev={x:px,yy:py};doc.setFillColor(...rgb('#0d9488'));doc.circle(px,py,0.9,'F');});
  const step=Math.ceil(n/8);sorted.forEach((r,i)=>{if(i%step===0||i===n-1){doc.setFont('helvetica','normal');doc.setFontSize(6);doc.setTextColor(100,116,139);doc.text(clean(r.month.slice(2)),xv(i),yBot+4,{align:'center'});}});
  y=yBot+10;}
 function countChart(items:{month:string;value:number}[],title:string,h=44){const sorted=[...items].sort((a,b)=>a.month.localeCompare(b.month));if(!sorted.length){text(`${title}: No recorded observations.`);return;}const maxV=Math.max(1,...sorted.map(r=>r.value));const{yv,yBot}=chartAxes(h,title,maxV,'');const n=sorted.length;const xv=(i:number)=>AXIS.l+((AXIS.r-AXIS.l)*(i+.5))/n;const bw=Math.min(8,((AXIS.r-AXIS.l)/n)*0.6);
  sorted.forEach((r,i)=>{const px=xv(i);doc.setFillColor(...rgb('#0d9488'));doc.rect(px-bw/2,yv(r.value),bw,yBot-yv(r.value),'F');});
  const step=Math.ceil(n/8);sorted.forEach((r,i)=>{if(i%step===0||i===n-1){doc.setFont('helvetica','normal');doc.setFontSize(6);doc.setTextColor(100,116,139);doc.text(clean(r.month.slice(2)),xv(i),yBot+4,{align:'center'});}});
  y=yBot+10;}
 function heatmap(matrix:{category:string;severity:string;total:number}[],title:string){space(30);doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(30,41,59);doc.text(clean(title),18,y);y+=5;if(!matrix.length){doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor(100,116,139);doc.text('No risk signals recorded.',18,y);y+=7;return;}
  const sevOrder=['critical','high','medium','low'];const sevs=sevOrder.filter(s=>matrix.some(r=>r.severity===s));const cats=[...new Set(matrix.map(r=>r.category))];const lw=42,cw=24,ch=7;
  doc.setFont('helvetica','normal');doc.setFontSize(7);sevs.forEach((s,ci)=>{doc.setTextColor(71,85,105);doc.text(clean(label(s)),lw+18+ci*cw+cw/2,y,{align:'center'});});y+=1;
  cats.forEach((c)=>{doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(30,41,59);doc.text(clean(label(c)),lw-2,y+ch-1.6,{align:'right'});
   sevs.forEach((s,ci)=>{const n=matrix.find(m=>m.category===c&&m.severity===s)?.total??0;const bg={critical:'#fee2e2',high:'#ffedd5',medium:'#fef3c7',low:'#f1f5f9'}[s]||'#f1f5f9';doc.setFillColor(...rgb(bg));doc.setDrawColor(...rgb('#e2e8f0'));doc.setLineWidth(0.2);doc.rect(lw+18+ci*cw,y,cw-0.6,ch,'FD');doc.setFont('helvetica','bold');doc.setFontSize(7.5);doc.setTextColor(n?15:203,23,42);doc.setTextColor(n?15:147,116,139);doc.text(String(n),lw+18+ci*cw+cw/2,y+ch-2.2,{align:'center'});});
   y+=ch;});
  y+=4;}
 function radar(q:Dashboard['quality']){const rowsR=[{name:'Health',v:q.average_health},{name:'Financial',v:q.average_financial_score},{name:'Operational',v:q.average_operational_score},{name:'Alignment',v:q.average_alignment}];if(rowsR.every(r=>r.v==null)){text('Decision quality radar: No assessed decisions in this selection.');return;}space(64);text('Decision quality radar (0-100 scale)',11,true);const cx=105,cy=y+30,R=24;
  const pt=(i:number,f:number):[number,number]=>{const a=i*Math.PI/2-Math.PI/2;return [cx+Math.cos(a)*R*f,cy+Math.sin(a)*R*f];};
  doc.setDrawColor(...rgb('#e2e8f0'));doc.setLineWidth(0.2);
  [0.25,0.5,0.75,1].forEach(f=>{const ring=rowsR.map((_,i)=>pt(i,f));const rel=ring.map((p2,i)=>{const nx=ring[(i+1)%ring.length];return [nx[0]-p2[0],nx[1]-p2[1]] as [number,number];});doc.lines(rel,ring[0][0],ring[0][1],[1,1]);});
  const vals=rowsR.map((r,i)=>pt(i,Math.max(0,Math.min(100,r.v??0))/100));doc.setDrawColor(...rgb('#0d9488'));doc.setLineWidth(0.6);const vrel=vals.map((p2,i)=>{const nx=vals[(i+1)%vals.length];return [nx[0]-p2[0],nx[1]-p2[1]] as [number,number];});doc.lines(vrel,vals[0][0],vals[0][1],[1,1]);
  rowsR.forEach((r,i)=>{const a=i*Math.PI/2-Math.PI/2;const lx=cx+Math.cos(a)*(R+10),ly2=cy+Math.sin(a)*(R+10);doc.setFont('helvetica','normal');doc.setFontSize(7);doc.setTextColor(30,41,59);doc.text(clean(`${r.name} ${fmt(r.v)}`),lx,ly2,{align:Math.abs(Math.cos(a))<0.01?'center':Math.cos(a)>0?'left':'right'});});
  y=cy+R+12;}
 // ── Report body ──
 text('PODDLE AI',12,true);text('Executive Governance Report',25,true);text(org,17,true);text(`Registration cohort: ${from??'All time'} to report retrieval (no upper date filter).`);text(`Governance generated: ${d.generated_at} | Patterns generated: ${p.generated_at}`);text('Confidential - organizational oversight. Share only with authorized recipients.');
 heading('Executive summary',30);
 kpiCards([
  {label:'Registered decisions',value:fmt(d.overview.total_decisions)},
  {label:'Synthesized decisions',value:fmt(p.coverage.synthesized_decisions)},
  {label:'Evidence verification rate',value:fmt(d.evidence.verification_rate,'%')},
  {label:'Critical risk signals',value:fmt(p.risk_intelligence.severity_distribution.find(x=>x.severity==='critical')?.total??0)},
  {label:'Outstanding actions',value:fmt(p.action_track_record.not_completed)},
  {label:'Unassigned outstanding actions',value:fmt(p.action_track_record.unassigned)},
 ]);
 text('Indicators support review; they are not findings of noncompliance or independently verified risk.');
 heading('Priority recommendations');rows(p.recommendations,r=>`${r.priority.toUpperCase()} | ${r.title}${r.affected_count===null?'':` (${r.affected_count})`}: ${r.description}`);
 heading('Decision provenance and oversight',48);
 donut(d.origins.map((r,i)=>({name:label(r.origin),value:r.total,color:PALETTE[i%PALETTE.length]})),'Decision origins (reported provenance; missing origin is not assumed human)');
 distChart(d.models.map(r=>({name:`${label(r.provider)} / ${r.model}`,value:r.total})),'Reported AI models');
 text('Record authorization (current recorded state, not a guarantee of validity)',11,true);
 distChart(d.authorization.map(r=>({name:label(r.status),value:r.total})),'Authorization states');
 distChart(d.organization_approvals.map(r=>({name:label(r.status),value:r.total})),'Separate organization approval mechanism (requests, not unique decisions)');
 metric('Approval requests',d.approval_requests.total);metric('Pending requests',d.approval_requests.pending);metric('Withdrawn requests',d.approval_requests.withdrawn);metric('Superseded requests',d.approval_requests.superseded);metric('Average completed review',d.approval_requests.average_completed_review_hours,' hours');
 heading('Evidence and accountability',52);
 donut([
  {name:'Verified',value:d.evidence.verified,color:EV_COLOR.verified},
  {name:'Not verified',value:d.evidence.not_verified,color:EV_COLOR.not_verified},
  {name:'Pending',value:d.evidence.pending,color:EV_COLOR.pending},
  {name:'Other or unknown',value:d.evidence.other_or_unknown,color:EV_COLOR.other_or_unknown},
 ],`Evidence verification (${d.evidence.total_claims} recorded claims; verification is recorded status, not proof of accuracy)`);
 metric('Evidence verification rate',d.evidence.verification_rate,'%');metric('Expired verified claims',d.evidence.expired_verified_claims);metric('Supporting files',d.evidence.supporting_files);metric('Claims with linked files',d.evidence.claims_with_linked_files);
 distChart(d.accountability?Object.entries(d.accountability).map(([k,v])=>({name:label(k),value:Number(v)||0})):[],'Category accountability (assignments only; not decision-specific overrides)');
 distChart(d.challenges.map(r=>({name:label(r.status),value:r.total})),'Decision challenges');
 heading('Decision quality',60);
 metric('Decisions with health scores',d.quality.assessed_decisions);radar(d.quality);bars([{name:'Health',value:d.quality.average_health},{name:'Financial clarity',value:d.quality.average_financial_score},{name:'Operational readiness',value:d.quality.average_operational_score},{name:'Alignment',value:d.quality.average_alignment}],100);text('AI-generated scores on a 0-100 scale, not measured business outcomes.');
 heading('Risk exposure',52);
 metric('Total signals',p.risk_intelligence.total_signals);metric('Decisions with risks',p.risk_intelligence.decisions_with_risks);
 donut(p.risk_intelligence.severity_distribution.map(r=>({name:label(r.severity),value:r.total,color:SEV_COLOR[r.severity]||'#94a3b8'})),'Risk severity distribution (AI-identified exposure, not measured risk tolerance)');
 heatmap(p.risk_intelligence.risk_matrix,'Risk exposure heatmap (signals by category and severity)');
 rows(p.risk_intelligence.category_distribution,r=>`${label(r.category)}: ${r.total} signals across ${r.decisions_affected} decisions`);
 text('Risk signals are AI-identified exposure, not actual incidents or risk tolerance.');
 heading('Bias fingerprint',40);
 bars(p.bias_fingerprint.map(r=>({name:`${r.bias_name} (${r.occurrences} flags, ${r.decisions_affected} decisions)`,value:r.prevalence})),100);text('Prevalence as % of synthesized decisions. Exact normalized labels; compound labels remain separate. Prevalence can overlap.');
 heading('Agent alignment and consensus');metric('Alignment score',p.agent_alignment.average_alignment_score,'/100');metric('Recorded conflicts',p.agent_alignment.total_conflicts);metric('Average tension',p.agent_alignment.average_tension,'/100');rows(p.agent_alignment.agent_pairs,r=>`${label(r.agent_a)} / ${label(r.agent_b)}: ${r.conflicts} conflicts; tension ${fmt(r.average_tension)}`);Object.entries(p.consensus_intelligence).forEach(([k,v])=>metric(label(k),v,k==='average_confidence'?'%':''));text('Agent consensus and confidence are model assessments, not independent evidence.');
 heading('Execution and decision dynamics',48);
 distChart(p.decision_velocity.map(r=>({name:label(r.velocity),value:r.total})),'Decision velocity (recorded synthesis classifications, not elapsed time)');
 distChart(p.confidence_trajectory.map(r=>({name:label(r.trajectory),value:r.total})),'Confidence trajectory');
 distChart(d.operational_status.map(r=>({name:label(r.status),value:r.total})),'Operational status');
 Object.entries(p.action_track_record).forEach(([k,v])=>metric(label(k),v,k.endsWith('_rate')?'%':''));text('Success rate applies to recorded completed action outcomes, not whole decisions.');
 heading('Blind spots and recurring themes');metric('Blind spots',p.blind_spot_intelligence.total_blind_spots);metric('Decisions with blind spots',p.blind_spot_intelligence.decisions_with_blind_spots);rows(p.blind_spot_intelligence.recurring_areas,r=>`${r.area}: ${r.decisions_affected} decisions`);rows(p.recurring_themes,r=>`${r.theme}: ${r.decisions_affected} decisions`);text('Recurrence uses matching recorded labels, not semantic clustering.');
 heading('Internal benchmarks');rows(p.internal_benchmarks,r=>`${label(r.category)}: ${r.total_decisions} decisions (${r.assessed_decisions} assessed); health ${fmt(r.average_health)}, financial ${fmt(r.average_financial_score)}, operational ${fmt(r.average_operational_score)}, alignment ${fmt(r.average_alignment)}`);text('Small samples are descriptive only. External benchmarks: '+(p.external_benchmarks.enabled?'Enabled':p.external_benchmarks.reason));
 heading('Financial commitments and audit activity',40);
 rows(d.financial_commitments,r=>`${r.currency}: ${fmt(r.total_amount)} (${r.commitment_count} commitments)`);text('Currencies are never combined; recorded amounts are not actual spending.');
 distChart(d.audit_activity.map(r=>({name:label(r.event_type),value:r.total})),'Audit activity by recorded event type');
 countChart(d.registration_trends.map(r=>({month:r.month,value:r.total})),'Registrations per month (UTC)');
 lineChart(d.health_trends.map(r=>({month:r.month,value:r.average_health})),'Average decision health per month (0-100, UTC)');
 heading('Methodology and limitations');text('Two separately authorized live queries use the same organization and registration-date lower bound. They are not an atomic snapshot and may differ during concurrent updates. Most metrics reflect latest available state; audit and health trends also filter event dates. Missing scores and outcomes are not zero. No additional AI calls are made. This report is not a certification or a complete audit log. Non-Latin characters may be replaced in this PDF version.');metric('Synthesis coverage',p.coverage.coverage_rate,'%');metric('Training records',p.coverage.training_records);
 const n=doc.getNumberOfPages();for(let i=1;i<=n;i++){doc.setPage(i);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(100,116,139);doc.text('PODDLE AI | Confidential governance report',18,12);doc.text(`${i} / ${n}`,192,287,{align:'right'});}
 const filename=`Poddle-Governance-${org.replace(/[^a-zA-Z0-9]+/g,'-').slice(0,60)}-${new Date().toISOString().slice(0,10)}.pdf`;
 return {doc,filename};
}

export function exportGovernanceReport(org:string, from:string|null, d:Dashboard, p:Pattern) {
 const {doc,filename}=buildGovernanceReportPdf(org,from,d,p);
 doc.save(filename);
}
