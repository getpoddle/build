// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AgentActionReviews from '../components/AgentActionReviews';
const invoke = vi.hoisted(() => vi.fn());
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke } } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const binding = 'b'.repeat(64);
const summary = { status:'pending_review', execution_allowed:false, approval_status:'not_granted', matches_current_inputs:true, required_review_count:2, eligible_designated_count:2, current_approval_count:0, rejection_count:0, escalation_count:0, recorded_review_count:0 };
const item = { authorization_id:'test-authorization',decision_id:'test-decision',decision_title:'Supplier renewal',decision_context:'Review supplier performance.',agent_name:'Procurement',binding_digest:binding,created_at:'2026-12-19T00:00:00Z',proposed_action:{action_code:'erp.purchase_order.create',amount_minor:10000,currency:'EUR',external_reference:'PO-1',action_digest:'a'.repeat(64)},policy_binding:{gate_status:'review_required',blockers:[{code:'INDEPENDENT_APPROVAL_REQUIRED'}]},human_review:summary,own_review:null,can_approve:true,can_reject:true,can_escalate:true};
function mount(organizationId?:string) {
 const qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
 return render(<QueryClientProvider client={qc}><AgentActionReviews userId="human-a" organizationId={organizationId}/></QueryClientProvider>);
}
it('loads only upon request and binds the recommendation to the displayed digest',async()=>{
 let recorded=false;
 invoke.mockImplementation(async (_name:string, {body}:{body:{action:string}})=>{
  if(body.action==='record'){recorded=true;return {data:{status:'recorded',execution_allowed:false,human_review:{...summary,current_approval_count:1}},error:null};}
  return {data:{status:'ok',execution_allowed:false,reviews:[recorded?{...item,own_review:{verdict:'approve',review_id:'receipt',recorded_at:'now'},can_approve:false,can_reject:false,can_escalate:false}:item],truncated:false},error:null};
 });
 mount();expect(invoke).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'View reviews'}));
 expect(await screen.findByText('Supplier renewal')).toBeTruthy();
 expect(screen.getByText(binding)).toBeTruthy();
 fireEvent.change(screen.getByLabelText('Your recommendation'),{target:{value:'approve'}});
 fireEvent.change(screen.getByLabelText('Rationale'),{target:{value:'Compared exact proposal against source'}});
 fireEvent.click(screen.getByRole('button',{name:'Record review'}));
 await waitFor(()=>expect(invoke).toHaveBeenCalledWith('enterprise-api-human-review',{body:{action:'record',authorization_id:'test-authorization',binding_digest:binding,verdict:'approve',rationale:'Compared exact proposal against source'}}));
 expect(await screen.findByText(/Your immutable receipt/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Record review'})).toBeNull();
});
it('admin escalates but cannot approve without designation; organization ID only on list',async()=>{
 invoke.mockResolvedValue({data:{status:'ok',execution_allowed:false,reviews:[{...item,can_approve:false,can_reject:false,can_escalate:true}]},error:null});
 mount('org-a');fireEvent.click(screen.getByRole('button',{name:'View reviews'}));
 await screen.findByText('Supplier renewal');
 expect(invoke).toHaveBeenCalledWith('enterprise-api-human-review',{body:{action:'list',organization_id:'org-a'}});
 expect(screen.queryByRole('option',{name:'Recommend approval'})).toBeNull();
 expect(screen.getByRole('option',{name:'Escalate for resolution'})).toBeTruthy();
});
it('stale or inactive response offers no actions; malformed positive permit fails closed',async()=>{
 invoke.mockResolvedValueOnce({data:{status:'ok',execution_allowed:false,reviews:[{...item,human_review:{...summary,status:'stale',matches_current_inputs:false},can_approve:false,can_reject:false,can_escalate:false}]},error:null});
 mount();fireEvent.click(screen.getByRole('button',{name:'View reviews'}));
 expect(await screen.findByText(/Captured inputs changed/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Record review'})).toBeNull();
 invoke.mockResolvedValueOnce({data:{status:'ok',execution_allowed:true,reviews:[item]},error:null});
 fireEvent.click(screen.getByRole('button',{name:'Refresh reviews'}));
 expect(await screen.findByRole('alert')).toBeTruthy();
 expect(screen.queryByText('Supplier renewal')).toBeNull();
});

it('shows signed source mismatch and offers no positive recommendation',async()=>{
 invoke.mockResolvedValue({data:{status:'ok',execution_allowed:false,reviews:[{...item,action_verification:{status:'source_mismatch',proof_level:'registered_source_signature',execution_allowed:false,approval_status:'not_granted',current_match_count:0,mismatch_count:1},can_approve:true}],truncated:false},error:null});
 mount();fireEvent.click(screen.getByRole('button',{name:'View reviews'}));
 expect(await screen.findByText(/Signed source disagrees/)).toBeTruthy();
 expect(screen.queryByRole('option',{name:'Recommend approval'})).toBeNull();
 expect(screen.getByRole('option',{name:'Reject action'})).toBeTruthy();
});

it('records a human outcome determination against the displayed receipt set, not execution permission',async()=>{
 const resolution={status:'pending_review',review_digest:binding,required_review_count:2,current_review_count:0,historical_review_count:0,eligible_review_count:2,determined_outcome:null,determined_result_digest:null,verification_level:'human_determination_only',execution_allowed:false};
 const candidates=[{receipt_id:'success-receipt',reporter_kind:'executor',outcome:'succeeded',result_digest:'a'.repeat(64),source_reference:'ERP order receipt',observed_at:'2026-12-19T00:00:00Z'},{receipt_id:'failure-receipt',reporter_kind:'signed_source',outcome:'failed',result_digest:'c'.repeat(64),source_reference:'ERP reconciliation',observed_at:'2026-12-19T00:00:01Z'},{receipt_id:'unknown-receipt',reporter_kind:'executor',outcome:'unknown',result_digest:'d'.repeat(64),source_reference:'ERP timeout',observed_at:'2026-12-19T00:00:02Z'}];
 const dispute={permit_id:'permit-1',decision_title:'Supplier order',agent_name:'Procurement',review_digest:binding,candidates,human_resolution:resolution,own_review:null,can_review:true};
 let voted=false;
 invoke.mockImplementation(async (_name:string,{body}:{body:{action:string}})=>{
   if(body.action==='record'){voted=true;return {data:{status:'recorded',execution_allowed:false,human_resolution:resolution},error:null};}
   return {data:{status:'ok',execution_allowed:false,reviews:[voted?{...dispute,own_review:{review_id:'vote',selected_receipt_id:null},can_review:false}:dispute]},error:null};
 });
 mount();expect(invoke).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'View disputes'}));
 await screen.findByText('Supplier order');
 expect(screen.getByText(/Underlying machine reports remain disputed/)).toBeTruthy();
 expect(screen.queryByRole('option',{name:/unknown/})).toBeNull();
 fireEvent.change(screen.getByLabelText('Your determination'),{target:{value:'unresolved'}});
 fireEvent.change(screen.getByLabelText('Review rationale'),{target:{value:'Conflicting evidence'}});
 expect((screen.getByRole('button',{name:'Record determination'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.change(screen.getByLabelText('Evidence reference'),{target:{value:'Investigation 12'}});
 fireEvent.click(screen.getByRole('button',{name:'Record determination'}));
 await waitFor(()=>expect(invoke).toHaveBeenCalledWith('enterprise-api-outcome-review',{body:{action:'record',permit_id:'permit-1',review_digest:binding,selected_receipt_id:null,rationale:'Conflicting evidence',evidence_reference:'Investigation 12'}}));
 expect(await screen.findByText('Your immutable outcome review is recorded.')).toBeTruthy();
});
