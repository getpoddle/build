import { describe, expect, it } from 'vitest';
import { API_SUITES, PUBLIC_API_CODES, suiteSelection } from './enterpriseApiCatalogue';
describe('enterprise API catalogue',()=>{
 it('exposes seven suites and fifteen unique independently callable capabilities',()=>{
  expect(API_SUITES).toHaveLength(7);
  expect(PUBLIC_API_CODES.size).toBe(15);
  expect(API_SUITES.reduce((n,s)=>n+s.codes.length,0)).toBe(15);
  for(const legacy of ['war_room_synthesis','live_deliberation','bias_fingerprint','board_brief']) expect(PUBLIC_API_CODES.has(legacy)).toBe(false);
 });
 it('marks none, partial and fully selected suites correctly, including saved selections',()=>{
  const codes=API_SUITES[0].codes;
  expect(suiteSelection(codes,[])).toEqual({count:0,checked:false,partial:false});
  expect(suiteSelection(codes,[codes[0]])).toEqual({count:1,checked:false,partial:true});
  expect(suiteSelection(codes,[...codes])).toEqual({count:4,checked:true,partial:false});
 });
});
