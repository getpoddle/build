import { knowledgePaths } from './render-knowledge-page.mjs';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { pages } from './enterprise-pages.mjs';
const root='https://poddleme.com';
const sitemap=readFileSync('dist/sitemap.xml','utf8');
const urls=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
assert.equal(urls.length,9+pages.length+knowledgePaths.length);
assert.equal(new Set(urls).size,urls.length);
const titles=new Set();
for(const url of urls){
 assert(url.startsWith(root+'/'));
 const path=new URL(url).pathname;
 const html=readFileSync('dist'+(path==='/'?'':path)+'/index.html','utf8');
 assert(html.includes('href="'+url+'"'), 'Canonical missing '+url);
 const title=html.match(/<title>(.*?)<\/title>/)?.[1];
 assert(title&&!titles.has(title),'Duplicate or missing title '+url);
 titles.add(title);
 assert(/<meta name="description" content="[^"]+"/.test(html),'Missing description '+url);
 assert(!/name="robots" content="noindex/i.test(html),'Unexpected noindex '+url);
}
for(const p of [...pages,...knowledgePaths.map(slug=>({slug}))]){
 const html=readFileSync('dist/'+p.slug+'/index.html','utf8');
 assert.equal((html.match(/<h1>/g)||[]).length,1);
 const modules=[...html.matchAll(/<script[^>]+type="module"[^>]*>/g)];
 assert.equal(modules.length,1);
 assert(modules[0][0].includes('data-public-analytics'));
 const src=modules[0][0].match(/src="([^"]+)"/)?.[1];
 assert(src&&existsSync('dist'+src));
 assert(html.includes('https://calendly.com/olu-poddleme/30min'));
 if (pages.some(page=>page.slug===p.slug)) assert(html.includes('href="/pricing"'));
 for(const match of html.matchAll(/href="(\/[^"]*)"/g)){
  const path=match[1];
  assert(existsSync('dist'+path)||existsSync('dist'+path+'/index.html'),'Broken internal link '+path);
 }
 for(const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(match[1]);
}
assert(existsSync('dist/enterprise-pages.css'));
console.log('Verified '+urls.length+' public documents, unique titles, canonical URLs, static landing pages and internal links.');

const llms=readFileSync('dist/llms.txt','utf8');
for(const [,url] of llms.matchAll(/\]\((https:\/\/poddleme\.com\/[^)]+)\)/g)) assert(urls.includes(url)||['/llms-full.txt','/product-facts.json'].some(p=>url===root+p&&existsSync('dist'+p)),'Unlisted llms.txt URL '+url);
const glossary=readFileSync('dist/knowledge/glossary/index.html','utf8');
const schemas=[...glossary.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
const set=schemas.find(s=>s['@type']==='DefinedTermSet');
assert(set&&set.hasDefinedTerm.length===18);
assert.equal(new Set(set.hasDefinedTerm.map(t=>t['@id'])).size,18);
for(const term of set.hasDefinedTerm) assert(glossary.includes('id="'+term['@id'].split('#')[1]+'"'));

for(const path of ['/',...pages.map(p=>'/'+p.slug),...knowledgePaths.map(p=>'/'+p)]){
 const html=readFileSync('dist'+(path==='/'?'':path)+'/index.html','utf8');
 const nodes=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m=>{const s=JSON.parse(m[1]);return s['@graph']||[s];});
 for(const id of ['organization','website','software']) assert.equal(nodes.filter(n=>n['@id']===root+'/#'+id).length,1,'Missing or duplicate identity '+id+' on '+path);
}

const facts=JSON.parse(readFileSync('dist/product-facts.json','utf8'));
const full=readFileSync('dist/llms-full.txt','utf8');
assert.equal(facts.website,root);
for(const p of facts.publicResources){assert(urls.includes(p.url));assert(full.includes('Source: '+p.url));}
assert(full.includes('Source: '+root+'/knowledge/glossary'));

for(const c of facts.capabilities){assert(urls.includes(c.source));assert(full.includes(c.description));assert(llms.includes(c.description));}
const active=facts.capabilities.filter(c=>c.availability==='implemented_in_source');
for(const path of ['/',...pages.map(p=>'/'+p.slug),...knowledgePaths.map(p=>'/'+p)]){
 const html=readFileSync('dist'+(path==='/'?'':path)+'/index.html','utf8');
 const nodes=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m=>{const s=JSON.parse(m[1]);return s['@graph']||[s];});
 const app=nodes.find(n=>n['@id']===root+'/#software');
 for(const c of active) assert(app.featureList.includes(c.name),'Missing capability '+c.name+' on '+path);
 for(const c of facts.capabilities.filter(c=>c.availability!=='implemented_in_source')) assert(!app.featureList.includes(c.name),'Unavailable capability advertised: '+c.name);
}
