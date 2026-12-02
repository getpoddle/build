import { graphFor, organization, website } from './site-identity.mjs';
import { terms } from './governance-terms.mjs';
import { articles } from './knowledge-articles.mjs';
const base='https://poddleme.com';
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export const knowledgePaths=['knowledge','knowledge/glossary',...articles.map(a=>a.slug)];
export function renderKnowledgePage(path){
 const a=articles.find(x=>x.slug===path);
 const glossary=path==='knowledge/glossary';
 if(!a&&!glossary&&path!=='knowledge') return null;
 const title=glossary?'Decision Governance Glossary':a?a.title:'Poddle Knowledge Centre';
 const description=glossary?'Definitions of enterprise decision governance, authorization, evidence and AI accountability terminology.':a?a.description:'Practical guides to enterprise decision governance, AI accountability, evidence and human authorization.';
 const url=base+'/'+path;
 const org=organization;
 const schema=graphFor({'@type':a?'Article':'CollectionPage','@id':url+(a?'#article':'#webpage'),headline:title,name:title,description,url,publisher:org,isPartOf:website,...(a?{author:org,mainEntityOfPage:url}:{})});
 const crumbs={'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{ '@type':'ListItem',position:1,name:'Home',item:base+'/'},{'@type':'ListItem',position:2,name:'Knowledge Centre',item:base+'/knowledge'},...((a||glossary)?[{'@type':'ListItem',position:3,name:title,item:url}]:[])]};
 const json=x=>JSON.stringify(x).replace(/</g,'\\u003c');
 const listing=articles.filter(x=>x.slug!==path).map(x=>'<article><h3><a href="/'+x.slug+'">'+esc(x.title)+'</a></h3><p>'+esc(x.description)+'</p></article>').join('');
 const termId=t=>t.toLowerCase().replace(/[^a-z0-9]+/g,'-');
 const termSet={'@context':'https://schema.org','@type':'DefinedTermSet','@id':url+'#terms',name:title,url,hasDefinedTerm:terms.map(([name,description])=>({'@type':'DefinedTerm','@id':url+'#'+termId(name),name,description,inDefinedTermSet:{'@id':url+'#terms'}}))};
 const body=glossary?'<section class="hero"><h1>'+esc(title)+'</h1><p class="lead">'+esc(description)+'</p></section><section><dl>'+terms.map(([name,definition])=>'<dt id="'+termId(name)+'"><h2>'+esc(name)+'</h2></dt><dd><p>'+esc(definition)+'</p></dd>').join('')+'</dl></section>':a?'<article><section class="hero"><p class="eyebrow">Poddle Knowledge Centre · Editorial guide</p><h1>'+esc(title)+'</h1><p class="lead">'+esc(description)+'</p></section>'+a.sections.map(([h,t])=>'<section><h2>'+esc(h)+'</h2><p>'+esc(t)+'</p></section>').join('')+'<section><h2>Explore the related capability</h2><a href="/'+a.related+'">Learn how Poddle supports this practice</a></section></article>':'<section class="hero"><p class="eyebrow">Enterprise decision governance</p><h1>'+esc(title)+'</h1><p class="lead">'+esc(description)+'</p></section>';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+(a?' | Poddle Knowledge Centre':' | Poddle AI')+'</title><meta name="description" content="'+esc(description)+'"><link rel="canonical" href="'+url+'"><meta name="robots" content="index, follow"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+url+'"><meta property="og:type" content="'+(a?'article':'website')+'"><link rel="stylesheet" href="/enterprise-pages.css"><link rel="icon" href="/favicon.ico"><script type="application/ld+json">'+json(schema)+'</script><script type="application/ld+json">'+json(crumbs)+'</script>'+(glossary?'<script type="application/ld+json">'+json(termSet)+'</script>':'')+'</head><body><header><nav><a class="brand" href="/">Poddle AI</a><a href="/knowledge">Knowledge Centre</a><a href="/knowledge/glossary">Glossary</a><a href="/enterprise">Enterprise</a><a href="/contact">Contact</a></nav></header><main>'+body+'<section><h2>'+(a?'Related guides':'Explore our guides')+'</h2><div class="cards">'+listing+'</div></section><section><h2>Explore Poddle AI</h2><a class="button" href="https://calendly.com/olu-poddleme/30min">Book a demo</a></section></main><footer><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a><p>© Poddle, Inc.</p></footer></body></html>';
}
