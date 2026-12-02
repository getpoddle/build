import { capabilities } from './product-capabilities.mjs';
export const identity = [
  {
    "@type": "Organization",
    "name": "Poddle AI",
    "url": "https://poddleme.com",
    "logo": "https://poddleme.com/images/logos/poddle-logo%20copy.png",
    "sameAs": [
      "https://twitter.com/poddleai",
      "https://www.linkedin.com/company/poddleai",
      "https://instagram.com/poddleai"
    ],
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "Customer Support",
      "email": "support@poddleme.com"
    },
    "@id": "https://poddleme.com/#organization",
    "legalName": "Poddle, Inc."
  },
  {
    "@type": "WebSite",
    "@id": "https://poddleme.com/#website",
    "url": "https://poddleme.com/",
    "name": "Poddle AI",
    "publisher": {
      "@id": "https://poddleme.com/#organization"
    }
  },
  {
    "@type": [
      "SoftwareApplication",
      "WebApplication"
    ],
    "name": "Poddle AI",
    "applicationCategory": "BusinessApplication",
    "operatingSystem": "Web browser",
    "description": "Poddle AI is Enterprise Decision Governance Infrastructure: intelligent deliberation, policy-driven authorization, auditable evidence, and outcome accountability for consequential decisions.",
    "url": "https://poddleme.com",
    "image": "https://poddleme.com/images/logos/poddle-logo%20copy.png",
    "author": {
      "@id": "https://poddleme.com/#organization"
    },
    "featureList": [
      "Intelligent Deliberation",
      "Seven-agent War Room",
      "Decision Policy Engine",
      "Human Authorization & Multi-approver Workflows",
      "Decision Ledger & Decision Trail",
      "Evidence ID & Version Fingerprinting",
      "Outcome Intelligence & Benefits Realization",
      "Institutional Intelligence",
      "Executive Decision Brief & Board Brief Reports",
      "Organizational Governance Report"
    ],
    "@id": "https://poddleme.com/#software",
    "publisher": {
      "@id": "https://poddleme.com/#organization"
    }
  }
];
identity[2].featureList = [...new Set([...identity[2].featureList, ...capabilities.filter(c=>c.availability==='implemented_in_source').map(c=>c.name)])];
identity[2].mainEntityOfPage = {'@id':'https://poddleme.com/enterprise#webpage'};
export const organization = {'@id':identity[0]['@id']};
export const website = {'@id':identity[1]['@id']};
export const software = {'@id':identity[2]['@id']};
export const graphFor = (...nodes)=>({'@context':'https://schema.org','@graph':[...identity,...nodes]});
