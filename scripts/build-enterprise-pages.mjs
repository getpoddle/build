import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { pages } from './enterprise-pages.mjs';
import { renderEnterprisePage } from './render-enterprise-page.mjs';
const manifest=JSON.parse(readFileSync('dist/.vite/manifest.json','utf8'));
const entry=manifest['src/lib/publicAnalytics.ts']?.file;
assert(entry,'Missing public analytics entry');
const withAnalytics=html=>html.replace('</body>','<script type="module" data-public-analytics src="/'+entry+'"></script></body>');
const sitemap=readFileSync('dist/sitemap.xml','utf8');
for(const p of pages){
 assert(sitemap.includes('<loc>https://poddleme.com/'+p.slug+'</loc>'));
 const html=withAnalytics(renderEnterprisePage(p));
 mkdirSync('dist/'+p.slug,{recursive:true});writeFileSync('dist/'+p.slug+'/index.html',html);
}
console.log('Generated '+pages.length+' fully static enterprise landing pages.');

import { knowledgePaths, renderKnowledgePage } from './render-knowledge-page.mjs';
for(const path of knowledgePaths){
 assert(sitemap.includes('<loc>https://poddleme.com/'+path+'</loc>'));
 mkdirSync('dist/'+path,{recursive:true});writeFileSync('dist/'+path+'/index.html',withAnalytics(renderKnowledgePage(path)));
}
