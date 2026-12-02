import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { pages } from './enterprise-pages.mjs';
const base='https://poddleme.com';
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const sitemap=readFileSync('dist/sitemap.xml','utf8');
const links=pages.map(p=>'<a href="/'+p.slug+'">'+esc(p.title)+'</a>').join('');
for(const p of pages){
 const url=base+'/'+p.slug, title=p.title+' | Poddle AI';
 assert(sitemap.includes('<loc>'+url+'</loc>'));
 const schema=JSON.stringify({'@context':'https://schema.org','@type':'WebPage',name:title,description:p.description,url,publisher:{'@type':'Organization',name:'Poddle AI',url:base}}).replace(/</g,'\\u003c');
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><meta name="description" content="'+esc(p.description)+'"><link rel="canonical" href="'+url+'"><meta name="robots" content="index, follow"><meta property="og:type" content="website"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(p.description)+'"><meta property="og:url" content="'+url+'"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="'+esc(title)+'"><meta name="twitter:description" content="'+esc(p.description)+'"><link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/enterprise-pages.css"><script type="application/ld+json">'+schema+'</script></head><body><header><nav aria-label="Main navigation"><a class="brand" href="/">Poddle AI</a><a href="/enterprise">Enterprise</a><a href="/about">About</a><a href="/contact">Contact</a><a class="button" href="https://calendly.com/olu-poddleme/30min">Book a demo</a></nav></header><main><section class="hero"><p class="eyebrow">Enterprise decision governance</p><h1>'+esc(p.title)+'</h1><p class="lead">'+esc(p.description)+'</p><p>'+esc(p.intro)+'</p><a class="button" href="https://calendly.com/olu-poddleme/30min">Book a demo</a> <a href="/pricing">Request an enterprise quote</a></section><section><h2>How Poddle supports this</h2><div class="cards">'+p.sections.map(([h,t])=>'<article><h3>'+esc(h)+'</h3><p>'+esc(t)+'</p></article>').join('')+'</div></section><section><h2>Illustrative enterprise use case</h2><p>'+esc(p.example)+'</p></section><section><h2>Frequently asked question</h2><h3>'+esc(p.q)+'</h3><p>'+esc(p.a)+'</p></section><section><h2>Explore the platform</h2><div class="links">'+links+'</div></section></main><footer><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/subprocessors">Subprocessors</a> · <a href="/contact">Contact</a><p>© Poddle, Inc.</p></footer></body></html>';
 assert(html.includes('<h1>')&&html.includes('rel="canonical"'));
 mkdirSync('dist/'+p.slug,{recursive:true});writeFileSync('dist/'+p.slug+'/index.html',html);
}
console.log('Generated '+pages.length+' fully static enterprise landing pages.');
