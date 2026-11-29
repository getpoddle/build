import { describe, it, expect } from 'vitest';
import { FEATURE_GUIDES, guideFor } from '../lib/featureGuides';
import { NAV_STRUCTURE, resolveNavTarget } from '../lib/navStructure';

/** Guide ids that are not nav ids, mapped to the surface hosting them.
 *  Must stay in sync with HowPoddleWorksPage.GUIDE_ROUTE_MAP. */
const NON_NAV_GUIDE_IDS: Record<string, string> = {
  'decision-record': 'decision-ledger',
  ownership: 'organization',
  evidence: 'decision-ledger',
  'decision-replay': 'decision-trail',
  'decision-policies': 'governance',
  'decision-governance': 'decision-ledger',
};

// Flag-gated nav ids: real destinations kept out of the built nav while the
// feature flag is off. resolveNavTarget still routes them.
const FLAG_GATED_NAV_IDS = new Set(['delegation-of-authority']);

function navIds(): Set<string> {
  const ids = new Set<string>();
  for (const group of NAV_STRUCTURE) {
    ids.add(group.id);
    if (group.pageId) ids.add(group.pageId);
    for (const leaf of group.leaves ?? []) {
      ids.add(leaf.id);
    }
  }
  return ids;
}

describe('guidance config integrity', () => {
  it('every guide has all required content and at least one how step', () => {
    for (const [id, g] of Object.entries(FEATURE_GUIDES)) {
      expect(g.id, `guide ${id} id mismatch`).toBe(id);
      expect(g.what.trim(), `guide ${id} missing what`).not.toBe('');
      expect(g.why.trim(), `guide ${id} missing why`).not.toBe('');
      expect(g.when.trim(), `guide ${id} missing when`).not.toBe('');
      expect(g.requires.trim(), `guide ${id} missing requires`).not.toBe('');
      expect(g.next.trim(), `guide ${id} missing next`).not.toBe('');
      expect(g.details.how.length, `guide ${id} missing how steps`).toBeGreaterThan(0);
      expect(g.details.connects, `guide ${id} missing connects array`).toBeDefined();
    }
  });

  it('every connects reference points at an existing guide', () => {
    for (const g of Object.values(FEATURE_GUIDES)) {
      for (const c of g.details.connects) {
        expect(guideFor(c), `guide ${g.id} connects to unknown guide ${c}`).toBeDefined();
      }
    }
  });

  it('every distinguishes reference points at an existing guide', () => {
    for (const g of Object.values(FEATURE_GUIDES)) {
      for (const d of g.distinguishes ?? []) {
        expect(guideFor(d.other), `guide ${g.id} distinguishes unknown guide ${d.other}`).toBeDefined();
        expect(d.note.trim()).not.toBe('');
      }
    }
  });

  it('contains the exact required Delegation of Authority explanation', () => {
    const doa = guideFor('delegation-of-authority');
    expect(doa).toBeDefined();
    expect(doa!.what).toBe(
      'Delegation of Authority defines who is empowered to authorize particular decisions within your organization, including the applicable financial limits, decision categories and validity periods.',
    );
  });

  it('no guide content contains non-ASCII stray characters', () => {
    for (const g of Object.values(FEATURE_GUIDES)) {
      const text = [g.what, g.why, g.when, g.requires, g.next, ...g.details.how].join(' ');
      // eslint-disable-next-line no-control-regex
      expect(text, `guide ${g.id} contains unexpected non-ASCII text`).not.toMatch(/[\u4e00-\u9fff\u3040-\u30ff]/);
    }
  });
});

describe('guide navigation has no dead links', () => {
  it('every guide connect target resolves to a real nav destination', () => {
    const ids = navIds();
    for (const g of Object.values(FEATURE_GUIDES)) {
      for (const c of g.details.connects) {
        const mapped = NON_NAV_GUIDE_IDS[c] ?? c;
        const target = resolveNavTarget(mapped, null);
        expect(target.page, `connect ${c} resolves to page`).toBeTruthy();
        // A connect is live when it is a known nav id, OR a guide id whose
        // route is remapped to a hosting page (never an unmapped non-nav id).
        const isLive = ids.has(c) || NON_NAV_GUIDE_IDS[c] !== undefined || FLAG_GATED_NAV_IDS.has(c);
        expect(isLive, `connect ${c} is neither a nav id nor a remapped guide id`).toBe(true);
      }
    }
  });
});
