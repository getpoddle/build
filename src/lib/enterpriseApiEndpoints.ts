// Compact, in-app mirror of public/developers/openapi.json (version 1.0.0).
// A unit test asserts the operation set stays in sync with the published spec.

export type ApiParam={name:string;in:'query'|'header';required?:boolean;description:string};
export type ApiOperation={
 id:string;
 method:'GET'|'POST';
 path:string;
 summary:string;
 description:string;
 params?:ApiParam[];
 bodyRequired?:string[];
 bodySample?:Record<string,unknown>;
};

const IDEM:ApiParam={name:'Idempotency-Key',in:'header',required:true,description:'Unique request UUID. Reuse it to safely retry; POST /v1/decisions requires it to be the returned decision identifier UUID.'};
const page=(extra:ApiParam[]=[]):ApiParam[]=>[
 {name:'decision_id',in:'query',description:'Optional decision identifier to scope the result.'},
 {name:'offset',in:'query',description:'Pagination offset.'},
 {name:'limit',in:'query',description:'Page size.'},
 ...extra,
];

export const API_OPERATIONS:ApiOperation[]=[
 {id:'get_access_summary',method:'GET',path:'/v1/access',summary:'Inspect credential capabilities and usage',description:'Returns the capabilities this credential is authorized for, with usage and limits.',params:[]},
 {id:'register_decision',method:'POST',path:'/v1/decisions',summary:'Register a decision, optionally start linked AI analysis',description:'Creates an organization-owned decision. workflow=register records only; analysis, governance, unified and quick workflows additionally enqueue linked processing and require those scopes and runtime flags.',params:[IDEM],bodyRequired:['title','description'],bodySample:{title:'Should we expand into a new market?',description:'Evaluate the financial and operational risks of entering the market.',category:'strategic',workflow:'register'}},
 {id:'get_decision',method:'GET',path:'/v1/decisions',summary:'Retrieve or discover registered decisions',description:'Pass decision_id for details, request_id to recover an integrated analysis, include for bundled sections, or view=unified for the unified record. Omit all to list organization decisions.',params:[{name:'decision_id',in:'query',description:'Decision identifier.'},{name:'request_id',in:'query',description:'Original Idempotency-Key of an integrated analysis; recover without re-running AI.'},{name:'include',in:'query',description:'Comma-separated sections (1–6) for a bundled read.'},{name:'view',in:'query',description:'Use unified for the validated unified decision record, or quick for quick-analysis results.'},{name:'offset',in:'query',description:'Pagination offset.'},{name:'limit',in:'query',description:'Page size (max 100).'}]},
 {id:'war_room',method:'POST',path:'/v1/war-room',summary:'War Room deliberation',description:'Starts an asynchronous War Room session. Poll GET /v1/session with the returned session_id. A decision_id links completion as advisory analysis on that decision.',params:[IDEM],bodyRequired:['question'],bodySample:{question:'What are the main risks of this decision?',context:'Background the deliberation should consider.'}},
 {id:'quick_analysis',method:'POST',path:'/v1/quick-analysis',summary:'Quick Analysis',description:'Single-request decision analysis for lighter questions.',params:[IDEM],bodyRequired:['question'],bodySample:{question:'Summarize the risks of this decision.',context:''}},
 {id:'session',method:'GET',path:'/v1/session',summary:'Retrieve an asynchronous session result',description:'Returns the current state and, when complete, the result of a War Room session.',params:[{name:'product',in:'query',required:true,description:'Currently war_room.'},{name:'session_id',in:'query',required:true,description:'Session identifier returned by POST /v1/war-room.'}]},
 {id:'decision_trail',method:'GET',path:'/v1/decision-trail',summary:'Decision trail',description:'Auditable trail of decision events.',params:page()},
 {id:'decision_replay',method:'GET',path:'/v1/decision-replay',summary:'Decision replay',description:'Step through the recorded decision timeline.',params:page()},
 {id:'decision_ledger',method:'GET',path:'/v1/decision-ledger',summary:'Decision ledger',description:'Canonical organization decision records, excluding encrypted records.',params:page()},
 {id:'decision_map',method:'GET',path:'/v1/decision-map',summary:'Decision map',description:'Structural view of decisions and their relationships.',params:page()},
 {id:'decision_ownership',method:'GET',path:'/v1/decision-ownership',summary:'Decision ownership',description:'Ownership and accountability for decisions.',params:page()},
 {id:'decision_assurance',method:'GET',path:'/v1/decision-assurance',summary:'Decision assurance',description:'Assurance checks and findings for decisions.',params:page()},
 {id:'decision_exposure',method:'GET',path:'/v1/decision-exposure',summary:'Decision exposure',description:'Exposure and risk concentration for decisions.',params:page()},
 {id:'delegation_of_authority',method:'GET',path:'/v1/delegation-of-authority',summary:'Delegation of authority',description:'Delegated authority records applicable to decisions.',params:page()},
 {id:'evidence_identification',method:'GET',path:'/v1/evidence-identification',summary:'Evidence identification',description:'Claims and evidence identified for verification.',params:page()},
 {id:'evidence_verification',method:'GET',path:'/v1/evidence-verification',summary:'Evidence verification',description:'Load an evidence claim for independent review; pass claim_id for a specific claim.',params:page([{name:'claim_id',in:'query',description:'Specific evidence claim to load.'}])},
 {id:'record_evidence_review',method:'POST',path:'/v1/evidence-verification',summary:'Record a separately credentialed evidence review',description:'Records an independent reviewer verdict using a dedicated reviewer credential and the claim digest from the GET read.',params:[{name:'decision_id',in:'query',required:true,description:'Decision identifier.'},{name:'claim_id',in:'query',required:true,description:'Evidence claim identifier.'},IDEM],bodyRequired:['claim_digest','verdict','source_reference','rationale'],bodySample:{claim_digest:'64-hex claim digest from the claim record',verdict:'verified',source_reference:'https://example.com/source',rationale:'Checked the claim against the source.'}},
 {id:'outcome_intelligence',method:'GET',path:'/v1/outcome-intelligence',summary:'Outcome intelligence',description:'Recorded outcomes and their relation to decisions.',params:page([{name:'view',in:'query',description:'Use reported to retrieve customer-reported outcomes.'}])},
 {id:'report_outcome',method:'POST',path:'/v1/outcome-intelligence',summary:'Record a customer-reported external outcome',description:'Records an organization-reported outcome. Stored as customer-reported and unverified.',params:[IDEM],bodyRequired:['decision_id','observation'],bodySample:{decision_id:'00000000-0000-0000-0000-000000000000',observation:'Describe the observed outcome.',lessons_learned:'What worked and what did not.',source_reference:'Optional source reference'}},
 {id:'pattern_intelligence',method:'GET',path:'/v1/pattern-intelligence',summary:'Pattern intelligence',description:'Cross-decision patterns for the organization.',params:page()},
 {id:'governance_reporting',method:'GET',path:'/v1/governance-reporting',summary:'Governance reporting',description:'Governance report data for the organization.',params:page()},
 {id:'request_agent_authorization',method:'POST',path:'/v1/authorizations',summary:'Record an agent action request for governance review',description:'Records a dedicated AI agent action request. Responses never permit execution; they record denied or review-required outcomes.',params:[IDEM,{name:'view',in:'query',description:'Use policy to bind existing policy and evidence inputs.'}],bodyRequired:['decision_id','action_code','amount_minor','currency','external_reference','action_digest'],bodySample:{decision_id:'00000000-0000-0000-0000-000000000000',action_code:'erp.purchase_order.create',amount_minor:10000,currency:'EUR',external_reference:'PO-1234',action_digest:'64-hex payload digest'}},
 {id:'read_agent_authorization_request',method:'GET',path:'/v1/authorizations',summary:'Retrieve historical agent request',description:'Recover a previous agent authorization request by its request ID.',params:[{name:'request_id',in:'query',required:true,description:'Original Idempotency-Key of the request.'},{name:'view',in:'query',description:'Use policy for policy-bound recovery.'}]},
 {id:'recordSignedActionObservation',method:'POST',path:'/v1/action-verifications',summary:'Record independently signed action observation',description:'Server-side candidate: records an Ed25519-signed observation from a dedicated action verifier credential.',params:[IDEM],bodyRequired:['authorization_id','binding_digest','observed_at','source_reference','observed_action','signature_hex'],bodySample:{authorization_id:'00000000-0000-0000-0000-000000000000',binding_digest:'binding digest from the authorization',observed_at:'2026-01-01T00:00:00Z',source_reference:'ERP system',observed_action:{},signature_hex:'64-hex Ed25519 signature'}},
 {id:'execution_permits',method:'POST',path:'/v1/execution-permits',summary:'Issue, consume or revoke a runtime permit',description:'Disabled server-only release candidate. Not available for customer integration yet.',params:[IDEM]},
 {id:'record_execution_outcome',method:'POST',path:'/v1/execution-outcomes',summary:'Record or reconcile an execution outcome',description:'Disabled server-only release candidate. Not available for customer integration yet.',params:[IDEM]},
 {id:'read_execution_outcomes',method:'GET',path:'/v1/execution-outcomes',summary:'Retrieve reconciled execution outcome records',description:'Disabled server-only release candidate. Not available for customer integration yet.',params:[{name:'decision_id',in:'query',required:true,description:'Decision identifier.'},{name:'offset',in:'query',description:'Pagination offset.'},{name:'limit',in:'query',description:'Page size.'}]},
];

export const OPERATION_GROUPS:{group:string;ids:string[]}[]=[
 {group:'Decision lifecycle',ids:['register_decision','get_decision']},
 {group:'AI Decision Intelligence',ids:['war_room','quick_analysis','session']},
 {group:'Decision Governance',ids:['decision_ledger','decision_trail','decision_replay','decision_map','decision_ownership','decision_assurance','decision_exposure','delegation_of_authority']},
 {group:'Agent governance',ids:['request_agent_authorization','read_agent_authorization_request','recordSignedActionObservation']},
 {group:'Evidence Intelligence',ids:['evidence_identification','evidence_verification','record_evidence_review']},
 {group:'Outcome & patterns',ids:['outcome_intelligence','report_outcome','pattern_intelligence']},
 {group:'Reporting',ids:['governance_reporting']},
 {group:'Credential',ids:['get_access_summary']},
 {group:'Execution (server-only candidates)',ids:['execution_permits','record_execution_outcome','read_execution_outcomes']},
];

export const findOperation=(id:string):ApiOperation=>{
 const op=API_OPERATIONS.find(o=>o.id===id);
 if(!op)throw new Error('Unknown operation '+id);
 return op;
};

export const PRODUCT_OPERATIONS:Record<string,string[]>={
 decision_ledger:['register_decision','get_decision','decision_ledger'],
 war_room:['war_room','session'],
 quick_analysis:['quick_analysis'],
 evidence_identification:['evidence_identification'],
 evidence_verification:['evidence_verification','record_evidence_review'],
 decision_trail:['decision_trail'],
 decision_replay:['decision_replay'],
 decision_map:['decision_map'],
 decision_ownership:['decision_ownership'],
 decision_assurance:['decision_assurance'],
 decision_exposure:['decision_exposure'],
 delegation_of_authority:['delegation_of_authority'],
 outcome_intelligence:['outcome_intelligence','report_outcome'],
 pattern_intelligence:['pattern_intelligence'],
 governance_report:['governance_reporting'],
};
// Agent governance operations require the combined assurance + delegation + ledger entitlements.
PRODUCT_OPERATIONS.agent_workforce_governance=['request_agent_authorization','read_agent_authorization_request'];
PRODUCT_OPERATIONS.action_verification=['recordSignedActionObservation'];

export type CatalogueItem={
 name:string;
 purpose:string;
 licenceCodes:readonly string[];
 operationIds:string[];
 appOnly?:string;
};

export const CUSTOMER_SUITES:{id:string;name:string;items:CatalogueItem[]}[]=[
 {id:'decision_intelligence',name:'Decision Intelligence',items:[
  {name:'War Room and Synthesis',purpose:'Structured multi-perspective deliberation on a decision question, processed asynchronously with retrievable session results.',licenceCodes:['war_room'],operationIds:['war_room','session']},
  {name:'Quick Analysis',purpose:'Fast single-request decision analysis for lighter questions.',licenceCodes:['quick_analysis'],operationIds:['quick_analysis']},
  {name:'Live Deliberation',purpose:'Interactive in-app deliberation workspace with guided perspectives.',licenceCodes:['war_room'],operationIds:[],appOnly:'Live deliberation runs in the Poddle app. No public API endpoint is documented yet.'},
  {name:'Evidence Identification',purpose:'Identify the claims and evidence a decision should verify before approval.',licenceCodes:['evidence_identification'],operationIds:['evidence_identification']},
  {name:'Evidence Verification',purpose:'Load evidence claims and record independently credentialed reviewer verdicts.',licenceCodes:['evidence_verification'],operationIds:['evidence_verification','record_evidence_review']},
 ]},
 {id:'decision_governance',name:'Decision Governance',items:[
  {name:'Decision Ledger',purpose:'Register decisions and read the canonical organization decision record.',licenceCodes:['decision_ledger'],operationIds:['register_decision','get_decision','decision_ledger']},
  {name:'Decision Trail',purpose:'Auditable trail of every event on a decision.',licenceCodes:['decision_trail'],operationIds:['decision_trail']},
  {name:'Decision Map',purpose:'Structural view of decisions and how they relate.',licenceCodes:['decision_map'],operationIds:['decision_map']},
  {name:'Decision Replay',purpose:'Step through the recorded decision timeline.',licenceCodes:['decision_replay'],operationIds:['decision_replay']},
  {name:'Decision Ownership',purpose:'Ownership and accountability for decisions.',licenceCodes:['decision_ownership'],operationIds:['decision_ownership']},
  {name:'Decision Assurance',purpose:'Assurance checks and findings for decisions.',licenceCodes:['decision_assurance'],operationIds:['decision_assurance']},
  {name:'Decision Exposure',purpose:'Exposure and risk concentration across decisions.',licenceCodes:['decision_exposure'],operationIds:['decision_exposure']},
  {name:'Delegation of Authority',purpose:'Delegated authority records that apply to decisions.',licenceCodes:['delegation_of_authority'],operationIds:['delegation_of_authority']},
  {name:'Agent Workforce Governance',purpose:'Record AI agent action requests for governance review and independent signed verification. Responses never permit execution.',licenceCodes:['decision_assurance','delegation_of_authority'],operationIds:['request_agent_authorization','read_agent_authorization_request','recordSignedActionObservation']},
 ]},
 {id:'organizational_intelligence',name:'Organizational Intelligence',items:[
  {name:'Outcome Intelligence',purpose:'Record and retrieve decision outcomes, including customer-reported external outcomes.',licenceCodes:['outcome_intelligence'],operationIds:['outcome_intelligence','report_outcome']},
  {name:'Pattern Intelligence',purpose:'Cross-decision patterns for the organization.',licenceCodes:['pattern_intelligence'],operationIds:['pattern_intelligence']},
  {name:'Institutional Memory',purpose:'Searchable record of why decisions were made, with trails and outcomes.',licenceCodes:['decision_ledger','decision_trail'],operationIds:['decision_ledger','decision_trail'],appOnly:'Partial API coverage through the Decision Ledger and Trail. The full in-app search experience is Poddle-app only.'},
  {name:'Bias Fingerprint',purpose:'Organization-level bias patterns in decision making.',licenceCodes:[],operationIds:[],appOnly:'Available in the Poddle app. No public API endpoint is documented yet.'},
  {name:'Decision Style',purpose:'How your organization tends to decide.',licenceCodes:[],operationIds:[],appOnly:'Available in the Poddle app. No public API endpoint is documented yet.'},
  {name:'Risk Tolerance',purpose:'Observed organizational risk appetite.',licenceCodes:[],operationIds:[],appOnly:'Available in the Poddle app. No public API endpoint is documented yet.'},
 ]},
 {id:'reporting',name:'Reporting',items:[
  {name:'Governance Report',purpose:'Governance report data for the organization.',licenceCodes:['governance_report'],operationIds:['governance_reporting']},
  {name:'Decision Record',purpose:'Unified decision record with validated sections via view=unified.',licenceCodes:['decision_ledger'],operationIds:['get_decision']},
  {name:'Decision Brief',purpose:'Executive-ready decision brief.',licenceCodes:[],operationIds:[],appOnly:'Generated in the Poddle app. No public API endpoint is documented yet.'},
  {name:'Board Brief',purpose:'Board-level governance brief.',licenceCodes:[],operationIds:[],appOnly:'Generated in the Poddle app. No public API endpoint is documented yet.'},
 ]},
];
