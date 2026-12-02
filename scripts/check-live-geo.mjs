const root='https://poddleme.com';
const agents=['OAI-SearchBot','Claude-SearchBot','PerplexityBot','Googlebot','bingbot'];
const paths=['/decision-governance','/knowledge/what-is-decision-governance','/research'];
let failures=0;
for(const agent of agents){for(const path of paths){try{const r=await fetch(root+path,{headers:{'User-Agent':agent},signal:AbortSignal.timeout(15000)});const h=await r.text();const ok=r.ok&&h.includes('href="'+root+path+'"')&&/<h1[ >]/i.test(h)&&!/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(h)&&!/<script[^>]+type=["']module["']/i.test(h)&&!/noindex/i.test(r.headers.get('x-robots-tag')||'');console.log(ok?'PASS':'FAIL',agent,path,r.status);if(!ok)failures++;}catch(e){console.log('FAIL',agent,path,e.message);failures++;}}}
for(const path of ['/robots.txt','/llms.txt','/llms-full.txt','/product-facts.json']){try{const r=await fetch(root+path,{signal:AbortSignal.timeout(15000)});const h=await r.text();const ok=r.ok&&(path.endsWith('.json')?JSON.parse(h).website===root:path==='/robots.txt'?h.includes('Sitemap: '+root+'/sitemap.xml'):h.startsWith('# Poddle AI'));console.log(ok?'PASS':'FAIL',path);if(!ok)failures++;}catch(e){console.log('FAIL',path,e.message);failures++;}}
console.log('User-agent simulations are not proof of actual crawler access, indexing or citations.');
process.exitCode=failures?1:0;
