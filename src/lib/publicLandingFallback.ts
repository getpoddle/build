import { renderKnowledgePage } from '../../scripts/render-knowledge-page.mjs';
import { pages } from '../../scripts/enterprise-pages.mjs';
import { renderEnterprisePage } from '../../scripts/render-enterprise-page.mjs';
export function renderPublicLandingFallback(): boolean {
  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '');
  const page = pages.find(p => p.slug === slug);
  const html = page ? renderEnterprisePage(page) : renderKnowledgePage(slug);
  if (!html) return false;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.head.replaceChildren(...Array.from(doc.head.childNodes).map(n => document.importNode(n, true)));
  document.body.replaceChildren(...Array.from(doc.body.childNodes).map(n => document.importNode(n, true)));
  return true;
}
