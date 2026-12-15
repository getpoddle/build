// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import EnterpriseApi from '../components/admin/EnterpriseApi';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn()}));
vi.mock('../lib/supabase',()=>({supabase:mocks}));
vi.mock('../components/admin/EnterpriseApiCredits',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiExecution',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiEconomics',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiDevelopers',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiCosts',()=>({default:()=>null}));
vi.mock('../components/admin/EnterpriseApiCommercial',()=>({default:()=>null}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
function setup(withContract=false){
 const accounts=[{id:'a',legal_company_name:'Internal A',status:'active'},{id:'b',legal_company_name:'Internal B',status:'paused'}];
 mocks.rpc.mockImplementation(async (name:string)=>name==='enterprise_api_admin_suites'?{data:[{suite_code:'decision_governance',product_code:'decision_ledger'}],error:null}:name==='enterprise_api_admin_allocate_suites'?{data:{status:'ok'},error:null}:{data:{products:[{code:'decision_ledger',display_name:'Decision Ledger',family:'governance',enabled:true,runtime_ready:true}],keys:[],entitlements:[],scopes:[],usage:[]},error:null});
 mocks.from.mockImplementation((table:string)=>({select:()=>table==='enterprise_accounts'?{order:async()=>({data:accounts,error:null})}:Promise.resolve({data:withContract?[{id:'c',account_id:'a',status:'active',start_date:'2026-01-01',end_date:'2027-01-01'}]:[],error:null})}));
 render(<EnterpriseApi/>);
}
describe('enterprise admin navigation',()=>{
 it('opens searchable catalogue and filters capabilities',async()=>{
  setup();fireEvent.click(await screen.findByRole('button',{name:'Product catalogue'}));
  expect(screen.getByText('Retrieve recorded decisions.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search capabilities'),{target:{value:'no match'}});
  expect(screen.queryByText('Retrieve recorded decisions.')).toBeNull();
 });
 it('requires a customer and contract before progressing',async()=>{
  setup();fireEvent.click(await screen.findByRole('button',{name:'Customer API setup'}));
  fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
  expect((screen.getByLabelText('Contract') as HTMLSelectElement).options.length).toBe(1);
  expect(screen.queryByRole('button',{name:'Save enterprise configuration'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'b'}});
  expect(screen.getByText('This account is not active. Activate it before testing access.')).toBeTruthy();
  expect(mocks.rpc.mock.calls.some(([name])=>name==='enterprise_api_admin_allocate_suites')).toBe(false);
 });
 it('allocates a suite through the bulk RPC',async()=>{
  setup(true);const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{
   fireEvent.click(await screen.findByRole('button',{name:'Customer API setup'}));
   fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'a'}});
   fireEvent.change(screen.getByLabelText('Contract'),{target:{value:'c'}});
   fireEvent.click(await screen.findByRole('checkbox',{name:/decision governance/i}));
   fireEvent.click(screen.getByRole('button',{name:'Save enterprise configuration'}));
   expect(mocks.rpc).toHaveBeenCalledWith('enterprise_api_admin_allocate_suites',expect.objectContaining({p_account:'a',p_contract:'c',p_suites:['decision_governance'],p_include:['decision_ledger']}));
  }finally{confirm.mockRestore();}
 });
});
