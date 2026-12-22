// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import EnterpriseDeveloper from '../pages/EnterpriseDeveloper';
import PlatformInvitations from '../components/admin/PlatformInvitations';
import EnterpriseApiDevelopers from '../components/admin/EnterpriseApiDevelopers';
import {resolveNavTarget} from '../lib/navStructure';
const mock=vi.hoisted(()=>({rpc:vi.fn(),functions:{invoke:vi.fn()}}));
vi.mock('../lib/supabase',()=>({supabase:mock}));
afterEach(()=>{cleanup();vi.clearAllMocks();vi.restoreAllMocks();});
describe('enterprise onboarding',()=>{
 it('exposes an actual in-app destination and clearly shows missing access',async()=>{
  mock.rpc.mockResolvedValue({data:[],error:null});
  expect(resolveNavTarget('enterprise-api',null).page).toBe('enterprise-api');
  render(<EnterpriseDeveloper embedded/>);
  expect(await screen.findByText('Your API access is not activated')).toBeTruthy();
  expect(screen.getByRole('link',{name:'Request access'}).getAttribute('href')).toBe('mailto:support@poddleme.com?subject=Enterprise%20API%20access');
 });
 it('offers independent developer registration and preserves the sales contact',()=>{
  const page=document.createElement('template');
  page.innerHTML=readFileSync('public/developers/index.html','utf8');
  const links=Array.from(page.content.querySelectorAll('a'));
  const register=links.find(a=>a.textContent?.trim()==='Register or sign in');
  const sales=links.find(a=>a.textContent?.trim()==='Contact sales');
  expect(register?.getAttribute('href')).toBe('./console.html');
  expect(sales?.getAttribute('href')).toBe('mailto:support@poddleme.com?subject=Enterprise%20API%20access');
  const consolePage=document.createElement('template');
  consolePage.innerHTML=readFileSync('public/developers/console.html','utf8');
  expect(consolePage.content.querySelector('#signup')).toBeTruthy();
  expect(consolePage.content.querySelector('#email')?.getAttribute('type')).toBe('email');
  expect(consolePage.content.querySelector('#company')).toBeTruthy();
 });
 it('shows configured access only with eligible features and keys',async()=>{
  mock.rpc.mockImplementation(async (name:string)=>name==='enterprise_api_developer_keys'?{data:[{id:'key1',account_id:'a',available:true,revoked_at:null,expires_at:'2099-01-01',products:['decision_ledger']}],error:null}:{data:[{account_id:'a',company:'Test',products:[{code:'decision_ledger',name:'Decision Ledger',available:true,consumed:1,monthly_limit:100}]}],error:null});
  render(<EnterpriseDeveloper embedded/>);
  expect(await screen.findByText('API access configured')).toBeTruthy();
  expect(screen.getByText('Try a decision')).toBeTruthy();
 });
 it('enables platform email only on server readiness, never claims delivery',async()=>{
  mock.functions.invoke.mockImplementation(async (_name:string,{body}:any)=>body.action==='list'?{data:{invitations:[],send_ready:true},error:null}:{data:{success:true,delivery_status:'submitted'},error:null});
  render(<PlatformInvitations/>);
  fireEvent.change(screen.getByLabelText('Recipient email'),{target:{value:'test@example.invalid'}});
  await waitFor(()=>expect((screen.getByRole('button',{name:'Send invitation email'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button',{name:'Send invitation email'}));
  expect(await screen.findByText(/Delivery is not yet confirmed/)).toBeTruthy();
 });
 it('stays disabled if server readiness is absent',async()=>{
  mock.functions.invoke.mockResolvedValue({data:{invitations:[],send_ready:false},error:null});
  render(<PlatformInvitations/>);
  fireEvent.change(screen.getByLabelText('Recipient email'),{target:{value:'test@example.invalid'}});
  expect(await screen.findByText(/Invitation sending is not enabled/)).toBeTruthy();
  expect((screen.getByRole('button',{name:'Send invitation email'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('grants only selected member and reports failed email separately',async()=>{
  vi.spyOn(window,'confirm').mockReturnValue(true);
  mock.rpc.mockImplementation(async (name:string)=>name==='enterprise_api_admin_developer_candidates'?{data:[{user_id:'u1',email:'test@example.invalid'}],error:null}:{data:[],error:null});
  mock.functions.invoke.mockResolvedValue({data:null,error:new Error('failed')});
  render(<EnterpriseApiDevelopers account="a"/>);
  await screen.findByText('test@example.invalid');
  fireEvent.change(screen.getByLabelText('Organization member'),{target:{value:'u1'}});
  fireEvent.click(screen.getByRole('button',{name:'Grant access & send email'}));
  expect(await screen.findByText(/Portal access granted, but email was not confirmed/)).toBeTruthy();
  expect(mock.rpc).toHaveBeenCalledWith('enterprise_api_admin_developer_access',{p_account:'a',p_user:'u1',p_grant:true});
  expect(mock.functions.invoke).toHaveBeenCalledWith('platform-invitations',{body:expect.objectContaining({action:'api_invite',account_id:'a',user_id:'u1',request_id:expect.any(String)})});
 });
 it('API-only email does not grant membership or issue a key',async()=>{
  vi.spyOn(window,'confirm').mockReturnValue(true);
  mock.rpc.mockResolvedValue({data:[],error:null});
  mock.functions.invoke.mockResolvedValue({data:{success:true,delivery_status:'submitted'},error:null});
  render(<EnterpriseApiDevelopers account="a"/>);
  fireEvent.click(screen.getByRole('button',{name:'Send API invitation email'}));
  expect(await screen.findByText(/Delivery is not yet confirmed/)).toBeTruthy();
  expect(mock.functions.invoke).toHaveBeenCalledWith('platform-invitations',{body:expect.objectContaining({action:'api_invite',account_id:'a',request_id:expect.any(String)})});
  expect(mock.rpc.mock.calls.some(([n])=>n==='enterprise_api_admin_developer_access')).toBe(false);
 });
});
