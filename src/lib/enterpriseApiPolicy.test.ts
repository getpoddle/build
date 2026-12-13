import {describe,it,expect} from 'vitest';
import {authorizeApiOperation,type ApiCredentialPolicy,type ApiContractPolicy} from './enterpriseApiPolicy';
const now=Date.parse('2026-12-13T00:00:00Z');
const credential:ApiCredentialPolicy={organizationId:'org-a',revoked:false,expiresAt:'2027-01-01T00:00:00Z',grants:[{module:'decision_ledger',permissions:['read']}]};
const contract:ApiContractPolicy={organizationId:'org-a',active:true,startsAt:'2026-01-01T00:00:00Z',endsAt:'2027-01-01T00:00:00Z',modules:['decision_ledger']};
const op={organizationId:'org-a',module:'decision_ledger',permission:'read'} as const;
describe('enterprise API policy',()=>{
 it('permits licensed scoped reads',()=>expect(authorizeApiOperation(credential,contract,op,now)).toBe(true));
 it('denies cross-tenant access',()=>expect(authorizeApiOperation(credential,contract,{...op,organizationId:'org-b'},now)).toBe(false));
 it('denies unlicensed modules',()=>expect(authorizeApiOperation(credential,{...contract,modules:[]},op,now)).toBe(false));
 it('denies writes with read-only credentials',()=>expect(authorizeApiOperation(credential,contract,{...op,permission:'write'},now)).toBe(false));
 it('denies revoked credentials',()=>expect(authorizeApiOperation({...credential,revoked:true},contract,op,now)).toBe(false));
 it('denies expired credentials',()=>expect(authorizeApiOperation({...credential,expiresAt:new Date(now).toISOString()},contract,op,now)).toBe(false));
 it('denies inactive contracts',()=>expect(authorizeApiOperation(credential,{...contract,active:false},op,now)).toBe(false));
 it('denies expired contracts',()=>expect(authorizeApiOperation(credential,{...contract,endsAt:new Date(now).toISOString()},op,now)).toBe(false));
 it('denies invalid dates',()=>expect(authorizeApiOperation({...credential,expiresAt:'invalid'},contract,op,now)).toBe(false));
 it('denies future contracts',()=>expect(authorizeApiOperation(credential,{...contract,startsAt:'2026-12-14T00:00:00Z'},op,now)).toBe(false));
});
