// Public HTTP capabilities with a documented, independently callable route.
// Existing commercial records are preserved; the legacy aliases are not new API scopes.
export const API_SUITES = [
 {id:'decision_governance',name:'Decision Governance',codes:['decision_ledger','decision_trail','decision_map','decision_replay']},
 {id:'accountability_assurance',name:'Decision Accountability & Assurance',codes:['decision_ownership','delegation_of_authority','decision_assurance','decision_exposure']},
 {id:'evidence_intelligence',name:'Evidence Intelligence',codes:['evidence_identification','evidence_verification']},
 {id:'outcome_intelligence',name:'Outcome Intelligence',codes:['outcome_intelligence']},
 {id:'pattern_intelligence',name:'Pattern Intelligence',codes:['pattern_intelligence']},
 {id:'enterprise_reporting',name:'Enterprise Reporting',codes:['governance_report']},
 {id:'ai_decision_intelligence',name:'AI Decision Intelligence',codes:['war_room','quick_analysis']},
] as const;
export const PUBLIC_API_CODES: ReadonlySet<string> = new Set(API_SUITES.flatMap(s=>Array.from(s.codes) as string[]));
export const suiteSelection = (codes:readonly string[],selected:readonly string[]) => {
 const count=codes.filter(c=>selected.includes(c)).length;
 return {count,checked:codes.length>0&&count===codes.length,partial:count>0&&count<codes.length};
};
