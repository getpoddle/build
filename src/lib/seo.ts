export interface SEOData {
  title: string;
  description: string;
  keywords?: string;
  ogImage?: string;
  canonical?: string;
}

export const pageSEO: Record<string, SEOData> = {
  "home": {
    "title": "Poddle AI | Enterprise AI Decision Governance",
    "description": "Govern consequential enterprise decisions with AI-assisted deliberation, evidence, human authorization and auditable decision records.",
    "canonical": "https://poddleme.com/"
  },
  "pricing": {
    "title": "Enterprise Licensing | Poddle AI",
    "description": "Explore organization-wide enterprise decision governance licensing and request a tailored quote or product demonstration.",
    "canonical": "https://poddleme.com/pricing"
  },
  "contact-us": {
    "title": "Contact Sales | Poddle AI",
    "description": "Contact Poddle AI to discuss enterprise decision governance, implementation requirements and product demonstrations.",
    "canonical": "https://poddleme.com/contact"
  },
  "about": {
    "title": "About Poddle AI | Decision Governance",
    "description": "Learn how Poddle AI helps organizations pressure-test, authorize and record consequential business decisions.",
    "canonical": "https://poddleme.com/about"
  },
  "team": {
    "title": "Our Team | Poddle AI",
    "description": "Meet the team behind Poddle AI and its enterprise decision governance platform.",
    "canonical": "https://poddleme.com/team"
  },
  "advisory": {
    "title": "Strategic Decision Advisory | Poddle AI",
    "description": "Explore Poddle Advisory services for leaders facing consequential decisions and strategic uncertainty.",
    "canonical": "https://poddleme.com/advisory"
  },
  "terms": {
    "title": "Terms of Service | Poddle AI",
    "description": "Read the terms governing use of Poddle AI.",
    "canonical": "https://poddleme.com/terms"
  },
  "privacy": {
    "title": "Privacy Policy | Poddle AI",
    "description": "Read Poddle AI’s privacy policy and information about personal data processing.",
    "canonical": "https://poddleme.com/privacy"
  },
  "subprocessors": {
    "title": "Subprocessors | Poddle AI",
    "description": "Review Poddle AI’s published subprocessor information.",
    "canonical": "https://poddleme.com/subprocessors"
  }
};

export function updatePageSEO(page: string, customData?: Partial<SEOData>, authenticated = false) {
  const seoData = { ...pageSEO[page] || pageSEO.home, ...customData };

  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const canonicalPath = seoData.canonical ? new URL(seoData.canonical).pathname : '';
  const publicPath = path === canonicalPath || (page === 'contact-us' && path === '/contact-us');
  const indexable = !!pageSEO[page] && publicPath && !(page === 'home' && authenticated) &&
    !window.location.search && (page !== 'home' || !window.location.hash || window.location.hash === '#home' || window.location.hash === '#product-in-action' || window.location.hash === '#workflow');
  updateMetaTag('name', 'robots', indexable ? 'index, follow' : 'noindex, nofollow');
  updateMetaTag('name', 'googlebot', indexable ? 'index, follow' : 'noindex, nofollow');
  document.title = seoData.title;

  updateMetaTag('name', 'description', seoData.description);

  if (seoData.keywords) {
    updateMetaTag('name', 'keywords', seoData.keywords);
  }

  updateMetaTag('property', 'og:title', seoData.title);
  updateMetaTag('property', 'og:description', seoData.description);

  updateMetaTag('name', 'twitter:title', seoData.title);
  updateMetaTag('name', 'twitter:description', seoData.description);

  if (seoData.canonical) {
    updateLinkTag('canonical', seoData.canonical);
    updateMetaTag('property', 'og:url', seoData.canonical);
    updateMetaTag('name', 'twitter:url', seoData.canonical);
  }

  if (seoData.ogImage) {
    updateMetaTag('property', 'og:image', seoData.ogImage);
    updateMetaTag('name', 'twitter:image', seoData.ogImage);
  }
}

function updateMetaTag(attribute: string, key: string, content: string) {
  let element = document.querySelector(`meta[${attribute}="${key}"]`);

  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }

  element.setAttribute('content', content);
}

function updateLinkTag(rel: string, href: string) {
  let element = document.querySelector(`link[rel="${rel}"]`);

  if (!element) {
    element = document.createElement('link');
    element.setAttribute('rel', rel);
    document.head.appendChild(element);
  }

  element.setAttribute('href', href);
}

export function addStructuredData(type: string, data: Record<string, unknown>) {
  const existingScript = document.querySelector(`script[data-schema="${type}"]`);
  if (existingScript) {
    existingScript.remove();
  }

  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.setAttribute('data-schema', type);
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    ...data,
  });

  document.head.appendChild(script);
}

export function setShareablePageMeta({
  title,
  description,
  url,
  image,
  type = 'article',
}: {
  title: string;
  description: string;
  url?: string;
  image?: string;
  type?: 'article' | 'profile' | 'website';
}) {
  document.title = `${title} | Poddle`;

  updateMetaTag('name', 'description', description);

  updateMetaTag('property', 'og:title', `${title} | Poddle`);
  updateMetaTag('property', 'og:description', description);
  updateMetaTag('property', 'og:type', type);
  updateMetaTag('property', 'og:site_name', 'Poddle');

  if (url) {
    updateMetaTag('property', 'og:url', url);
    updateLinkTag('canonical', url);
  }

  const ogImage = image || 'https://poddleme.com/og-image.png';
  updateMetaTag('property', 'og:image', ogImage);
  updateMetaTag('property', 'og:image:width', '1200');
  updateMetaTag('property', 'og:image:height', '630');

  updateMetaTag('name', 'twitter:card', 'summary_large_image');
  updateMetaTag('name', 'twitter:title', `${title} | Poddle`);
  updateMetaTag('name', 'twitter:description', description);
  updateMetaTag('name', 'twitter:image', ogImage);
  updateMetaTag('name', 'twitter:site', '@poddleai');
}

export function addBreadcrumbStructuredData(breadcrumbs: Array<{ name: string; url: string }>) {
  const itemListElement = breadcrumbs.map((crumb, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: crumb.name,
    item: crumb.url,
  }));

  addStructuredData('breadcrumb', {
    '@type': 'BreadcrumbList',
    itemListElement,
  });
}

export function injectNoIndex() {
  updateMetaTag('name', 'robots', 'noindex, nofollow');
  updateMetaTag('name', 'googlebot', 'noindex, nofollow');
}
