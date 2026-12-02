import { readFileSync, writeFileSync } from 'node:fs';
import { pages } from './enterprise-pages.mjs';
import { articles } from './knowledge-articles.mjs';
import { terms } from './governance-terms.mjs';
const root='https://poddleme.com';
const url=slug=>root+'/'+slug;
const capabilities=[
  {
    "name": "Decision ownership",
    "source": "https://poddleme.com/decision-governance",
    "description": "Assign domain owners and backup owners by decision category; ownership is distinct from approval authority.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Evidence verification",
    "source": "https://poddleme.com/evidence-verification",
    "description": "Link supporting files to individual claims, record verification status and retain evidence revisions. Attaching evidence does not verify its factual accuracy.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Human authorization",
    "source": "https://poddleme.com/human-authorization",
    "description": "Submit decision records for designated human review, track approval cycles, and record approval or rejection. Eligibility and configured governance requirements determine authorization.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Auditable decision records",
    "source": "https://poddleme.com/decision-trail",
    "description": "Review decision events, evidence revisions, decision versions and approval history. Auditability does not itself establish compliance.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Decision assurance",
    "source": "https://poddleme.com/decision-assurance",
    "description": "Distinguish outstanding prerequisites, pending authorization, authorization blockers, overdue obligations, confirmed governance exceptions and unavailable evaluation.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Decision exposure",
    "source": "https://poddleme.com/finance-decisions",
    "description": "Group recorded financial commitments by currency and separate pending, authorized and rejected commitments. Review largest pending commitments and recorded outcome measurements; missing amounts are not estimated.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Delegation of Authority",
    "source": "https://poddleme.com/delegation-of-authority",
    "description": "Institutional authority grant functionality is developed but not enabled in the current release configuration. It is designed to evaluate decision categories, financial ceilings, currency and validity periods; production enforcement is not confirmed.",
    "availability": "not_enabled_in_release_configuration"
  }
];
const facts={name:'Poddle AI',legalName:'Poddle, Inc.',website:root,category:'Enterprise decision governance and AI accountability',description:'AI-assisted deliberation, evidence management, decision ownership, human authorization and auditable decision records for consequential private-sector enterprise decisions.',licensing:'Custom enterprise licensing; invitation-based access',demo:'https://calendly.com/olu-poddleme/30min',limitations:['AI recommendations do not confer authorization.','Decision governance complements rather than replaces AI model governance.'],capabilities,publicResources:[...pages,...articles].map(p=>({title:p.title,url:url(p.slug)}))};
writeFileSync('dist/product-facts.json',JSON.stringify(facts,null,2)+'\n');
const full=['# Poddle AI — public reference text',facts.description,'Public editorial content, not independent validation or customer evidence. Examples are illustrative.','## Product capabilities and availability',...capabilities.map(c=>'- '+c.name+' — '+c.description+' Source: '+c.source),...pages.map(p=>['## '+p.title,'Source: '+url(p.slug),p.description,p.intro,...p.sections.map(([h,t])=>'### '+h+'\n'+t),'Illustrative example: '+p.example,'### '+p.q,p.a].join('\n\n')),...articles.map(a=>['## '+a.title,'Source: '+url(a.slug),a.description,...a.sections.map(([h,t])=>'### '+h+'\n'+t)].join('\n\n')),'## Glossary','Source: '+url('knowledge/glossary'),...terms.map(([n,d])=>'- '+n+': '+d),'## Research','Research agenda: '+url('research')+' — working papers are subject to editorial approval.'].join('\n\n');
writeFileSync('dist/llms-full.txt',full+'\n');
const index=readFileSync('dist/llms.txt','utf8');
writeFileSync('dist/llms.txt',index+'\n## Capability reference\n'+capabilities.map(c=>'- ['+c.name+']('+c.source+'): '+c.description).join('\n')+'\n## Machine-readable resources\n- [Full public reference text]('+url('llms-full.txt')+')\n- [Product fact sheet]('+url('product-facts.json')+')\n');
