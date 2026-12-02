import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const host='poddleme.com';
const key='a7d4e83b6c912f50d8a34e7c2b965f01';
const root='https://'+host;
const keyLocation=root+'/'+key+'.txt';
const sitemap=readFileSync('public/sitemap.xml','utf8');
const allowed=new Set([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]));
const urlList=[...new Set(process.argv.slice(2))];
assert(urlList.length,'Supply explicitly changed, published sitemap URLs as arguments.');
for(const url of urlList){assert(allowed.has(url),'Not a public sitemap URL: '+url);assert.equal(new URL(url).hostname,host);}
const liveKey=await fetch(keyLocation,{redirect:'error',signal:AbortSignal.timeout(15000)});
assert(liveKey.ok && (await liveKey.text()).trim()===key,'Deploy and verify the IndexNow key first');
async function fetchPage(url){
  let current=url;
  for(let i=0;i<6;i++){
    const response=await fetch(current,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    if(![301,302,303,307,308].includes(response.status)) return response;
    const location=response.headers.get('location');
    assert(location,'Redirect missing location: '+current);
    const next=new URL(location,current);
    assert(next.protocol==='https:' && next.hostname===host && !next.port && !next.username && !next.password,'Unexpected redirect destination: '+next.href);
    console.log('Redirect: '+current+' -> '+next.href);
    current=next.href;
  }
  throw new Error('Too many redirects: '+url);
}
for(const url of urlList){console.log('Checking '+url);const response=await fetchPage(url);assert(response.ok,'Live page unavailable: '+url);const html=await response.text();const canonical=html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1];assert.equal(canonical,url,'Canonical not verified in live HTML: '+url);assert(!/noindex/i.test(response.headers.get('x-robots-tag')||''),'Page blocked by response header: '+url);assert(!/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html),'Page blocked by robots meta: '+url);}
const response=await fetch('https://api.indexnow.org/indexnow',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({host,key,keyLocation,urlList}),signal:AbortSignal.timeout(15000)});
assert([200,202].includes(response.status),'IndexNow submission failed: '+response.status);
console.log('IndexNow accepted '+urlList.length+' notification(s); HTTP '+response.status+'. Indexing is not guaranteed.');
