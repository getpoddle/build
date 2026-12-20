// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import ApiDecisionHandoff from '../components/ApiDecisionHandoff';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('../lib/supabase',()=>({supabase:{rpc}}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const draft={decision_id:'12345678-1234-1234-1234-123456789012',organization_id:'abcdef12-1234-1234-1234-123456789012',title:'Renew contract',description:'Original API context',created_at:'2026-12-20T12:00:00Z'};
function mount(){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><ApiDecisionHandoff userId="human"/></QueryClientProvider>);}
it('requires explicit custody acceptance and reason, opens the same draft without claiming approval',async()=>{
 let adopted=false;
 rpc.mockImplementation(async(name:string)=>name==='enterprise_api_adopt_decision'?(adopted=true,{data:{status:'adopted',decision_id:draft.decision_id,lifecycle_status:'draft',authorization_status:'not_evaluated',execution_allowed:false},error:null}):{data:{status:'ok',decisions:adopted?[]:[draft]},error:null});
 mount();expect(rpc).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'View API drafts'}));
 await screen.findByText('Renew contract');
 expect((screen.getByRole('button',{name:'Adopt draft'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('Handoff reason'),{target:{value:'Accountable for review'}});
 fireEvent.click(screen.getByRole('checkbox'));
 fireEvent.click(screen.getByRole('button',{name:'Adopt draft'}));
 await waitFor(()=>expect(rpc).toHaveBeenCalledWith('enterprise_api_adopt_decision',{p_decision:draft.decision_id,p_reason:'Accountable for review'}));
 expect((await screen.findByRole('link',{name:'Open decision'})).getAttribute('href')).toBe('#workspace/'+draft.decision_id);
});
it('does not present a positive or mismatched response as success',async()=>{
 rpc.mockResolvedValueOnce({data:{status:'ok',decisions:[draft]},error:null}).mockResolvedValueOnce({data:{status:'adopted',decision_id:draft.decision_id,lifecycle_status:'approved',execution_allowed:true},error:null});
 mount();fireEvent.click(screen.getByRole('button',{name:'View API drafts'}));await screen.findByText('Renew contract');
 fireEvent.change(screen.getByLabelText('Handoff reason'),{target:{value:'Accept custody'}});fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Adopt draft'}));
 expect(await screen.findByRole('alert')).toBeTruthy();expect(screen.queryByRole('link',{name:'Open decision'})).toBeNull();
});
