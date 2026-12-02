import { graphFor } from './site-identity.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const pages = [
  [
    "/",
    "Poddle AI | Enterprise AI Decision Governance",
    "Govern consequential enterprise decisions with AI-assisted deliberation, evidence, human authorization and auditable decision records."
  ],
  [
    "/pricing",
    "Enterprise Licensing | Poddle AI",
    "Explore organization-wide enterprise decision governance licensing and request a tailored quote or product demonstration."
  ],
  [
    "/contact",
    "Contact Sales | Poddle AI",
    "Contact Poddle AI to discuss enterprise decision governance, implementation requirements and product demonstrations."
  ],
  [
    "/about",
    "About Poddle AI | Decision Governance",
    "Learn how Poddle AI helps organizations pressure-test, authorize and record consequential business decisions."
  ],
  [
    "/team",
    "Our Team | Poddle AI",
    "Meet the team behind Poddle AI and its enterprise decision governance platform."
  ],
  [
    "/advisory",
    "Strategic Decision Advisory | Poddle AI",
    "Explore Poddle Advisory services for leaders facing consequential decisions and strategic uncertainty."
  ],
  [
    "/terms",
    "Terms of Service | Poddle AI",
    "Read the terms governing use of Poddle AI."
  ],
  [
    "/privacy",
    "Privacy Policy | Poddle AI",
    "Read Poddle AI’s privacy policy and information about personal data processing."
  ],
  [
    "/subprocessors",
    "Subprocessors | Poddle AI",
    "Review Poddle AI’s published subprocessor information."
  ]
];
const base = readFileSync('dist/index.html','utf8');
const escape = s => s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const sitemap = readFileSync('dist/sitemap.xml','utf8');
for (const [path,title,description] of pages) {
  const url = 'https://poddleme.com'+path;
  assert(sitemap.includes('<loc>'+url+'</loc>'), 'Missing sitemap entry: '+path);
  let html = base.replace(/<title>[^<]*<\/title>/,()=>'<title>'+escape(title)+'</title>');
  html = html.replace(/<link rel="canonical"[^>]*>/,()=>'<link rel="canonical" href="'+url+'" id="canonical-link" />');
  for (const [key,value] of Object.entries({'name:title':title,'name:description':description,'property:og:title':title,'property:og:description':description,'property:og:url':url,'name:twitter:title':title,'name:twitter:description':description,'name:twitter:url':url})) {
    const separator=key.indexOf(':');
    const attr=key.slice(0,separator), name=key.slice(separator+1);
    const pattern=new RegExp('(<meta '+attr+'="'+name+'" content=")[^"]*(")');
    assert(pattern.test(html),'Missing metadata: '+key);
    html=html.replace(pattern,(_,a,b)=>a+escape(value)+b);
  }
  if(path==='/') {
    html=html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g,'');
    html=html.replace('</head>',()=>'<script type="application/ld+json">'+JSON.stringify(graphFor()).replace(/</g,'\\u003c')+'</script></head>');
  }
  if(path!=='/') {
    html=html.replace(/<noscript>[\s\S]*?<\/noscript>/gi,()=>'<noscript><main><h1>'+escape(title)+'</h1><p>'+escape(description)+'</p><p>Enable JavaScript to view the full page.</p><a href="/">Home</a> · <a href="/contact">Contact</a></main></noscript>');
    html=html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  }
  const dir=join('dist',path.slice(1));mkdirSync(dir,{recursive:true});
  writeFileSync(join(dir,'index.html'),html);
  assert(html.includes('href="'+url+'"'),'Canonical missing: '+path);
}
console.log('SEO metadata and sitemap verified for '+pages.length+' public routes.');

await import('./build-enterprise-pages.mjs');

await import('./build-geo.mjs');
