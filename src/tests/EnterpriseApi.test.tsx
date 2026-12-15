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
function setup(){
 const accounts=[{id:'a',legal_company_name:'Internal A',status:'active'},{id:'b',legal_company_name:'Internal B',status:'paused'}];
 mocks.rpc.mockResolvedValue({data:{products:[{code:'decision_ledger',display_name:'Decision Ledger',family:'governance',enabled:true,runtime_ready:true}],keys:[],entitlements:[],scopes:[],usage:[]},error:null});
 mocks.from.mockImplementation((table:string)=>({select:()=>table==='enterprise_accounts'?{order:async()=>({data:accounts,error:null})}:Promise.resolve({data:[],error:null})}));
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
  expect((screen.getByRole('button',{name:'Continue'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Customer'),{target:{value:'b'}});
  expect(screen.getByText('This account is not active. Activate it before testing access.')).toBeTruthy();
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
 });
});
