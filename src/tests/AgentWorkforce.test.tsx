// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AgentWorkforcePage from '../pages/AgentWorkforcePage';
import { NAV_STRUCTURE, resolveNavTarget } from '../lib/navStructure';
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: mocks }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-a' } }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
function setup(authorized=true) {
 const agent = { agent_id:'agent-a', agent_name:'Procurement assistant', action_code:'erp.review', category:'financial', max_amount_minor:100, currency:'EUR', authority_reference:'DOC-A', expires_at:'2099-01-01T00:00:00Z', revoked_at:null as string|null };
 mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ in: async () => ({ data: authorized ? [{organization_id:'org-a',organizations:{name:'A'}},{organization_id:'org-b',organizations:{name:'B'}}] : [], error:null }) }) }) });
 mocks.rpc.mockImplementation(async (name:string,args:{p_organization:string;p_agent?:string}) => {
  if(name==='enterprise_api_organization_revoke_agent') { agent.revoked_at='2026-12-19T00:00:00Z'; return {data:true,error:null}; }
  return {data:args.p_organization==='org-a'?[{...agent}]:[],error:null};
 });
 const queryClient = new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={queryClient}><AgentWorkforcePage /></QueryClientProvider>);
}
it('has a real Governance navigation target',()=>{
 expect(NAV_STRUCTURE.find(g=>g.id==='governance')?.leaves).toContainEqual({id:'agent-workforce',label:'Agent Workforce'});
 expect(resolveNavTarget('agent-workforce',null)).toEqual({page:'agent-workforce',activeId:'agent-workforce'});
});
it('loads the selected organization, revokes its agent and clears the view after switching',async()=>{
 setup(); expect(await screen.findByText('Procurement assistant')).toBeTruthy();
 const confirm = vi.spyOn(window,'confirm').mockReturnValue(true);
 try{
  fireEvent.click(screen.getByRole('button',{name:'Revoke credential'}));
  await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith('enterprise_api_organization_revoke_agent',{p_organization:'org-a',p_agent:'agent-a'}));
  expect(await screen.findByText('Revoked')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Organization'),{target:{value:'org-b'}});
  expect(await screen.findByText(/No agents registered/)).toBeTruthy();
  expect(screen.queryByText('Procurement assistant')).toBeNull();
 }finally{confirm.mockRestore();}
});
it('does not request agent data without owner or administrator membership',async()=>{
 setup(false);
 expect(await screen.findByText(/available to organization owners/)).toBeTruthy();
 expect(mocks.rpc).not.toHaveBeenCalled();
});
