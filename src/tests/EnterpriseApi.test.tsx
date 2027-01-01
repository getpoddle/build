// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import EnterpriseApi from '../components/admin/EnterpriseApi';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),functions:{invoke:vi.fn()}}));
vi.mock('../lib/supabase',()=>({supabase:mocks}));
vi.mock('../components/admin/EnterpriseApiCredits',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiExecution',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiEconomics',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiDevelopers',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiCosts',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiCommercial',()=>({default:()=>null}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
function setup(withContract=false,withAgent=false,withWorkforce=false,onManageCustomer?: (id:string)=>void){
 // Keep active test entitlements active regardless of when CI runs.
 // Actual validity checks remain unchanged; only synthetic fixtures move.
 const now=Date.now();
 const validFrom=new Date(now-7*86400000).toISOString();
 const validUntil=new Date(now+365*86400000).toISOString();
 const contractStart=validFrom.slice(0,10);
 const contractEnd=validUntil.slice(0,10);
 const accounts=[{id:'a',legal_company_name:'Internal A',status:'active',organization_id:'org-a'},{id:'b',legal_company_name:'Internal B',status:'paused',organization_id:'org-b'}];
 const products=[{code:'decision_ledger',display_name:'Decision Ledger',family:'governance',enabled:true,runtime_ready:true},...(withAgent?[{code:'decision_assurance',display_name:'Decision Assurance',family:'governance',enabled:true,runtime_ready:true},{code:'delegation_of_authority',display_name:'Delegation of Authority',family:'governance',enabled:true,runtime_ready:true},{code:'war_room',display_name:'War Room',family:'decision_intelligence',enabled:true,runtime_ready:true},{code:'evidence_verification',display_name:'Evidence Verification',family:'governance',enabled:true,runtime_ready:true}]:[])];
 let entitlements:Record<string,unknown>[]=withAgent?products.map(p=>({account_id:'a',contract_id:'c',product_code:p.code,enabled:true,monthly_limit:10,requests_per_minute:10,valid_from:validFrom,valid_until:validUntil})):[];
 mocks.functions.invoke.mockResolvedValue({data:{credential:'synthetic-test-secret',agent_id:'agent-fixture'},error:null});
 mocks.rpc.mockImplementation(async (name:string,args?:any)=>{
  if(name==='enterprise_api_admin_action_verifiers')return {data:[],error:null};
  if(name==='enterprise_api_admin_evidence_reviewers')return {data:[],error:null};
  if(name==='enterprise_api_admin_agent_grants')return {data:withWorkforce&&args.p_account==='a'?[{agent_id:'agent-a',key_id:'key-a',agent_name:'Procurement assistant',action_code:'erp.purchase_order.create',category:'operational',max_amount_minor:10000,currency:'EUR',authority_reference:'DOC-1'}]:[],error:null};
  if(name==='enterprise_api_admin_suites')return {data:[{suite_code:'decision_governance',product_code:'decision_ledger'}],error:null};
  if(name==='enterprise_api_admin_allocate_public_suites'){entitlements=args.p_include.map((product_code:string)=>({account_id:'a',contract_id:'c',product_code,enabled:true,monthly_limit:args.p_limit,requests_per_minute:args.p_rate,valid_from:args.p_from,valid_until:args.p_until}));return {data:{status:'ok'},error:null};}
  return {data:{products,keys:withWorkforce?[{id:'key-a',account_id:'a',expires_at:validUntil,revoked_at:null}]:[],entitlements,scopes:withWorkforce?['decision_ledger','decision_assurance','delegation_of_authority'].map(product_code=>({key_id:'key-a',product_code})):[],usage:[]},error:null};
 });
 mocks.from.mockImplementation((table:string)=>({insert:(row:any)=>({select:()=>({single:async()=>{accounts.push({id:'new-company',legal_company_name:row.legal_company_name,status:row.status,organization_id:null as any});return {data:{id:'new-company'},error:null};}})}),select:()=>table==='enterprise_accounts'?{order:async()=>({data:accounts,error:null})}:Promise.resolve({data:withContract?(table==='enterprise_licences'?[{account_id:'a',contract_id:'c',organization_id:'org-a',status:'active',access_start:contractStart,access_end:contractEnd}]:[{id:'c',account_id:'a',status:'active',start_date:contractStart,end_date:contractEnd}]):[],error:null})}));
 render(<EnterpriseApi onManageCustomer={onManageCustomer}/>);
}
describe('enterprise admin navigation',()=>{
 it('opens searchable catalogue and filters capabilities',async()=>{
  setup();fireEvent.click(await screen.findByRole('button',{name:'API catalogue'}));
  expect(screen.getByText('Retrieve recorded decisions.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search capabilities'),{target:{value:'no match'}});
  expect(screen.queryByText('Retrieve recorded decisions.')).toBeNull();
 });
 it('requires a customer and contract before progressing',async()=>{
  setup();fireEvent.click(await screen.findByRole('button',{name:'Customer access'}));
  fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
  expect((screen.getByLabelText('Contract') as HTMLSelectElement).options.length).toBe(1);
  expect(screen.queryByRole('button',{name:'Save enterprise configuration'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'b'}});
  expect(screen.getByText('This customer is not active. Complete customer setup before issuing live access.')).toBeTruthy();
  expect(mocks.rpc.mock.calls.some(([name])=>name==='enterprise_api_admin_allocate_public_suites')).toBe(false);
 });
 it('allocates a suite through the bulk RPC',async()=>{
  setup(true);const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{
   fireEvent.click(await screen.findByRole('button',{name:'Customer access'}));
   fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
   const suite=await screen.findByRole('checkbox',{name:/decision governance/i});
   expect((suite as HTMLInputElement).checked).toBe(false);
   fireEvent.click(suite);
   expect((suite as HTMLInputElement).checked).toBe(true);
   expect(screen.getByText('Unsaved selection')).toBeTruthy();
   fireEvent.click(screen.getByRole('button',{name:'Save enterprise configuration'}));
   expect(mocks.rpc).toHaveBeenCalledWith('enterprise_api_admin_allocate_public_suites',expect.objectContaining({p_account:'a',p_contract:'c',p_suites:[],p_include:['decision_ledger']}));
   await waitFor(()=>expect(screen.getByText('Saved selection')).toBeTruthy());
   fireEvent.click(screen.getByRole('button',{name:'Credentials'}));
   fireEvent.click(screen.getByRole('button',{name:'Capabilities & limits'}));
   expect((await screen.findByRole('checkbox',{name:/decision governance/i}) as HTMLInputElement).checked).toBe(true);
  }finally{confirm.mockRestore();}
 });
});

it('provisions an explicitly constrained agent using least privilege by default',async()=>{
 setup(true,true);
 fireEvent.click(await screen.findByRole('button',{name:'Customer access'}));
 fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
 fireEvent.click(screen.getByRole('button',{name:'Credentials'}));
 await waitFor(()=>expect((screen.getByRole('option',{name:'Dedicated AI agent (review only)'}) as HTMLOptionElement).disabled).toBe(false));
 fireEvent.change(screen.getByLabelText('Credential type'),{target:{value:'agent'}});
 expect((screen.getByRole('checkbox',{name:'War Room'}) as HTMLInputElement).checked).toBe(false);
 fireEvent.change(screen.getByLabelText('Agent name'),{target:{value:'Test agent'}});
 fireEvent.change(screen.getByLabelText('Exact action code'),{target:{value:'erp.purchase_order.create'}});
 fireEvent.change(screen.getByLabelText('Maximum amount (minor currency units)'),{target:{value:'10000'}});
 fireEvent.change(screen.getByLabelText('Customer delegation reference'),{target:{value:'DOC-1'}});
 fireEvent.change(screen.getByLabelText('Credential duration'),{target:{value:'test'}});
 await waitFor(()=>expect((screen.getByRole('button',{name:'Generate API key (test)'}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.click(screen.getByRole('button',{name:'Generate API key (test)'}));
 await waitFor(()=>expect(mocks.functions.invoke).toHaveBeenCalledWith('enterprise-api-admin-credential',expect.objectContaining({body:expect.objectContaining({account_id:'a',products:expect.arrayContaining(['decision_ledger','decision_assurance','delegation_of_authority']),agent:expect.objectContaining({agent_name:'Test agent',action_code:'erp.purchase_order.create',max_amount_minor:10000,authority_reference:'DOC-1'})})})));
 const body=mocks.functions.invoke.mock.calls[0][1].body;
 expect(body.products).toHaveLength(3);
 expect(await screen.findByText(/Dedicated agent ID: agent-fixture/)).toBeTruthy();
});

it('issues a separate evidence-only reviewer credential without extra scopes',async()=>{
 setup(true,true);
 mocks.functions.invoke.mockResolvedValue({data:{credential:'synthetic-review-secret',reviewer_id:'reviewer-fixture'},error:null});
 fireEvent.click(await screen.findByRole('button',{name:'Customer access'}));
 fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
 fireEvent.click(screen.getByRole('button',{name:'Credentials'}));
 await waitFor(()=>expect((screen.getByRole('option',{name:'Dedicated evidence reviewer'}) as HTMLOptionElement).disabled).toBe(false));
 fireEvent.change(screen.getByLabelText('Credential type'),{target:{value:'reviewer'}});
 expect((screen.getByRole('checkbox',{name:'Evidence Verification'}) as HTMLInputElement).checked).toBe(true);
 expect((screen.getByRole('checkbox',{name:'Decision Ledger'}) as HTMLInputElement).checked).toBe(false);
 expect((screen.getByRole('checkbox',{name:'Decision Ledger'}) as HTMLInputElement).disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('Reviewer name'),{target:{value:'Independent evidence reviewer'}});
 fireEvent.change(screen.getByLabelText('Reviewer authority reference'),{target:{value:'DOC-2'}});
 fireEvent.change(screen.getByLabelText('Credential duration'),{target:{value:'test'}});
 await waitFor(()=>expect((screen.getByRole('button',{name:'Generate API key (test)'}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.click(screen.getByRole('button',{name:'Generate API key (test)'}));
 await waitFor(()=>expect(mocks.functions.invoke).toHaveBeenCalledWith('enterprise-api-admin-credential',expect.objectContaining({body:expect.objectContaining({account_id:'a',products:['evidence_verification'],reviewer:{name:'Independent evidence reviewer',authority_reference:'DOC-2'}})})));
 expect(await screen.findByText(/Dedicated reviewer ID: reviewer-fixture/)).toBeTruthy();
});

it('shows only the selected account agent grants, with review-only status and existing revoke action',async()=>{
 setup(true,true,true);
 fireEvent.click(await screen.findByRole('button',{name:'Agent Workforce'}));
 fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
 expect(await screen.findByText('Procurement assistant')).toBeTruthy();
 expect(screen.getByText('erp.purchase_order.create')).toBeTruthy();
 expect(screen.getByText(/Credential valid · Review only/)).toBeTruthy();
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
 try{
  fireEvent.click(screen.getByRole('button',{name:'Revoke agent credential'}));
  await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith('enterprise_api_admin_revoke',{p_key:'key-a'}));
  await waitFor(()=>expect((screen.getByLabelText('Customer') as HTMLSelectElement).disabled).toBe(false));
  fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'b'}});
  expect(await screen.findByText('No registered agents for this customer.')).toBeTruthy();
  expect(screen.queryByText('Procurement assistant')).toBeNull();
  expect((screen.getByRole('button',{name:'Register agent'}) as HTMLButtonElement).disabled).toBe(true);
 }finally{confirm.mockRestore();}
});

it('opens existing dedicated agent registration from the workforce view with least privilege',async()=>{
 setup(true,true);
 fireEvent.click(await screen.findByRole('button',{name:'Agent Workforce'}));
 fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
 await waitFor(()=>expect((screen.getByRole('button',{name:'Register agent'}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.click(screen.getByRole('button',{name:'Register agent'}));
 expect((screen.getByLabelText('Credential type') as HTMLSelectElement).value).toBe('agent');
 expect((screen.getByRole('checkbox',{name:'War Room'}) as HTMLInputElement).checked).toBe(false);
 expect(screen.getByLabelText('Agent name')).toBeTruthy();
});

it('issues a distinct signed source credential with only its public key',async()=>{
 setup(true,true);
 mocks.functions.invoke.mockResolvedValue({data:{credential:'synthetic-source-secret',verifier_id:'verifier-fixture'},error:null});
 fireEvent.click(await screen.findByRole('button',{name:'Customer access'}));
 fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
 fireEvent.click(screen.getByRole('button',{name:'Credentials'}));
 await waitFor(()=>expect((screen.getByRole('option',{name:'Signed action verifier'}) as HTMLOptionElement).disabled).toBe(false));
 fireEvent.change(screen.getByLabelText('Credential type'),{target:{value:'verifier'}});
 expect((screen.getByRole('checkbox',{name:'Evidence Verification'}) as HTMLInputElement).checked).toBe(true);
 expect((screen.getByRole('checkbox',{name:'Decision Ledger'}) as HTMLInputElement).disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('Source name'),{target:{value:'ERP verifier'}});
 fireEvent.change(screen.getByLabelText('Source authority reference'),{target:{value:'DOC-3'}});
 fireEvent.change(screen.getByLabelText(/Ed25519 public key/),{target:{value:'a'.repeat(64)}});
 fireEvent.change(screen.getByLabelText('Credential duration'),{target:{value:'test'}});
 await waitFor(()=>expect((screen.getByRole('button',{name:'Generate API key (test)'}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.click(screen.getByRole('button',{name:'Generate API key (test)'}));
 await waitFor(()=>expect(mocks.functions.invoke).toHaveBeenCalledWith('enterprise-api-admin-credential',expect.objectContaining({body:expect.objectContaining({account_id:'a',products:['evidence_verification'],action_verifier:{name:'ERP verifier',authority_reference:'DOC-3',public_key_hex:'a'.repeat(64)}})})));
 expect(await screen.findByText(/Action verifier ID: verifier-fixture/)).toBeTruthy();
});

it('registers a company directly and routes to commercial setup without issuing a credential',async()=>{
 const manage=vi.fn();
 setup(false,false,false,manage);
 fireEvent.click(await screen.findByRole('button',{name:'Add company'}));
 fireEvent.change(screen.getByLabelText('Legal company name'),{target:{value:'New Company'}});
 fireEvent.change(screen.getByLabelText('Contact email'),{target:{value:'contact@example.invalid'}});
 fireEvent.click(screen.getByRole('button',{name:'Register company'}));
 await screen.findByRole('option',{name:'New Company (onboarding)'});
 expect((screen.getByLabelText('Customer') as HTMLSelectElement).value).toBe('new-company');
 fireEvent.click(screen.getByRole('button',{name:'Manage company & licence'}));
 expect(manage).toHaveBeenCalledWith('new-company');
 expect(mocks.functions.invoke).not.toHaveBeenCalled();
});
