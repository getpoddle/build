// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { API_OPERATIONS, OPERATION_GROUPS, CUSTOMER_SUITES, PRODUCT_OPERATIONS, findOperation } from '../lib/enterpriseApiEndpoints';
import { samplesFor, buildUrl } from '../components/developer/apiClient';

const spec=JSON.parse(readFileSync('public/developers/openapi.json','utf8')) as {paths:Record<string,Record<string,{operationId?:string;summary?:string}>>};

describe('enterprise API endpoint mirror',()=>{
 it('covers every operationId in the published OpenAPI spec',()=>{
  const specIds=new Set<string>();
  for(const ops of Object.values(spec.paths))for(const o of Object.values(ops))if(typeof o==='object'&&o&&o.operationId)specIds.add(o.operationId);
  const mirrorIds=new Set(API_OPERATIONS.map(o=>o.id));
  const missing=[...specIds].filter(id=>!mirrorIds.has(id));
  const extra=[...mirrorIds].filter(id=>!specIds.has(id));
  expect(missing,('missing from mirror: '+missing.join(', '))).toEqual([]);
  expect(extra,('not in spec: '+extra.join(', '))).toEqual([]);
 });
 it('keeps method and path aligned with the spec',()=>{
  for(const op of API_OPERATIONS){
   const entry=spec.paths[op.path]?.[op.method.toLowerCase()];
   expect(entry,'op '+op.id).toBeTruthy();
   expect(entry.operationId).toBe(op.id);
  }
 });
 it('routes every operation through a group, product map, or explicit execution group',()=>{
  const grouped=new Set(OPERATION_GROUPS.flatMap(g=>g.ids));
  for(const op of API_OPERATIONS)expect(grouped.has(op.id),'ungrouped '+op.id).toBe(true);
  const productized=new Set(Object.values(PRODUCT_OPERATIONS).flat());
  for(const op of API_OPERATIONS){
   if(['get_access_summary','execution_permits','record_execution_outcome','read_execution_outcomes'].includes(op.id))continue;
   expect(productized.has(op.id),'no product mapping for '+op.id).toBe(true);
  }
 });
 it('catalogue references only known operations and codes licence requirements',()=>{
  const ids=new Set(API_OPERATIONS.map(o=>o.id));
  for(const suite of CUSTOMER_SUITES)for(const item of suite.items){
   for(const id of item.operationIds)expect(ids.has(id),'unknown op '+id+' in '+item.name).toBe(true);
   if(item.operationIds.length===0)expect(item.appOnly,'in-app-only items must explain themselves: '+item.name).toBeTruthy();
   if(!item.appOnly)expect(item.licenceCodes.length,'licence requirement missing for '+item.name).toBeGreaterThan(0);
  }
 });
});

describe('playground samples and urls',()=>{
 it('never interpolates a real key into samples',()=>{
  const op=findOperation('register_decision');
  const samples=samplesFor(op,buildUrl(op,{}),JSON.stringify(op.bodySample));
  expect(samples.length).toBe(4);
  for(const s of samples){expect(s.code).toContain('PODDLE_API_KEY');expect(s.code).not.toMatch(/pdl_live_[0-9a-f]{8}/);}
 });
 it('builds query urls from provided fields only',()=>{
  const op=findOperation('session');
  expect(buildUrl(op,{product:'war_room',session_id:'abc'})).toContain('product=war_room&session_id=abc');
  expect(buildUrl(op,{product:'war_room',session_id:'  '})).not.toContain('session_id=');
 });
});
