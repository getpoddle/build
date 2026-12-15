// Node 20+. Read-only external acceptance test. Never prints credentials or records.
import { readFile } from 'node:fs/promises';
const key=process.env.PODDLE_API_KEY;
if(!/^pdl_live_[0-9a-f]{64}$/.test(key||'')) throw new Error('Set PODDLE_API_KEY to a dedicated test credential');
const spec=JSON.parse(await readFile(new URL('../public/developers/openapi.json',import.meta.url),'utf8'));
const base='https://poddleme.com';
let failed=0;
async function check(path,token,expected,description){
 try {
 const r=await fetch(base+'/.netlify/functions/enterprise-gateway'+path,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(30000)});
 const body=await r.json();
 const ok=expected.includes(r.status)&&(r.status!==200||(body.status==='ok'&&Array.isArray(body.data)));
 console.log(description, r.status, ok?'PASS':'FAIL'); if(!ok)failed++;
 }catch{console.log(description,'FAIL (network or response error)');failed++;}
}
for(const [path,methods] of Object.entries(spec.paths)){
 if(!methods.get||path==='/v1/session')continue;
 await check(path,key,[200],path);
}
await check('/v1/decision-ledger','pdl_live_'+'0'.repeat(64),[401,403,404],'Invalid credential rejected');
process.exitCode=failed?1:0;
console.log('Failures:',failed,'; AI POST, session, cross-tenant and quota tests require separate fixtures.');
