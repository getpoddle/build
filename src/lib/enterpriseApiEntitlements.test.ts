import {describe,it,expect} from 'vitest';
import {resolveApiModules} from './enterpriseApiEntitlements';
const active={status:'active',source:'enterprise_licence',in_grace:false};
describe('API entitlement resolution',()=>{
 it('accepts explicit API capabilities only',()=>expect(resolveApiModules({...active,capabilities:['api:decision_ledger','war_room','api:unknown']})).toEqual(['decision_ledger']));
 it('denies default application access',()=>expect(resolveApiModules({...active,capabilities:null})).toEqual([]));
 it('denies grace',()=>expect(resolveApiModules({...active,status:'grace',in_grace:true,capabilities:['api:decision_ledger']})).toEqual([]));
 it('denies missing licence',()=>expect(resolveApiModules({...active,source:'no_active_licence',capabilities:['api:decision_ledger']})).toEqual([]));
 it('denies malformed data',()=>expect(resolveApiModules(null)).toEqual([]));
});
