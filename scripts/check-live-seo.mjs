import { readFileSync } from 'node:fs';
const root='https://poddleme.com';
const expected=[...readFileSync('public/sitemap.xml','utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
const fetchText=async url=>{const r=await fetch(url,{redirect:'follow',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);return {text:await r.text(),url:r.url};};
let failures=0;
const report=(ok,label)=>{console.log((ok?'PASS ':'FAIL ')+label);if(!ok)failures++;};
try{const {text}=await fetchText(root+'/sitemap.xml');const actual=[...text.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);report(actual.length===expected.length&&expected.every(u=>actual.includes(u)),'Live sitemap matches repository ('+actual.length+'/'+expected.length+')');}catch(e){report(false,'Sitemap: '+e.message);}
try{const {text}=await fetchText(root+'/llms.txt');report(text.startsWith('# Poddle AI')&&text.includes(root+'/research'),'Live llms.txt');}catch(e){report(false,'llms.txt: '+e.message);}
for(const url of expected){try{const {text,url:final}=await fetchText(url);const canonical=text.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1];const title=text.match(/<title>([^<]+)<\/title>/i)?.[1];report(canonical===url&&!!title&&new URL(final).hostname===new URL(root).hostname,url+' | '+(title||'missing title')+' | canonical: '+(canonical||'missing'));}catch(e){report(false,url+' | '+e.message);}}
console.log(failures+' failed checks. Raw HTML checks do not establish indexing or browser rendering.');
process.exitCode=failures?1:0;
