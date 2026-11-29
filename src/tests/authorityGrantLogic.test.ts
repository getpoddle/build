import { describe, it, expect, vi } from 'vitest';

// The supabase client touches window at module init; node test env has none.
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }),
  },
}));

import { authorityUsableNow, authorityDisplayState, authorityCategoryLabel, type AuthorityGrant } from '../lib/authorityGrant';

const DAY = 24 * 60 * 60 * 1000;

function grant(over: Partial<AuthorityGrant> = {}): AuthorityGrant {
  const now = new Date();
  return {
    id: 'g1',
    organization_id: 'org1',
    grantee_user_id: 'u1',
    authority_title: 'Treasurer',
    scope: 'all',
    applicable_categories: [],
    financial_limit: null,
    financial_currency: null,
    valid_from: new Date(now.getTime() - 10 * DAY).toISOString(),
    valid_until: null,
    status: 'active',
    granted_by: 'owner1',
    revoked_by: null,
    revocation_reason: null,
    created_at: new Date(now.getTime() - 10 * DAY).toISOString(),
    ...over,
  };
}

describe('authorityUsableNow', () => {
  it('active inside validity window is usable', () => {
    expect(authorityUsableNow(grant())).toBe(true);
  });

  it('revoked grant is never usable again', () => {
    expect(authorityUsableNow(grant({ status: 'revoked' }))).toBe(false);
  });

  it('expired grant cannot authorize new decisions', () => {
    const g = grant({ valid_until: new Date(Date.now() - DAY).toISOString() });
    expect(authorityUsableNow(g)).toBe(false);
    expect(authorityDisplayState(g)).toBe('expired');
  });

  it('not-yet-valid grant is unusable and reported as not yet valid', () => {
    const g = grant({ valid_from: new Date(Date.now() + 5 * DAY).toISOString() });
    expect(authorityUsableNow(g)).toBe(false);
    expect(authorityDisplayState(g)).toBe('not_yet_valid');
  });

  it('unlimited authority is explicit: no financial limit means usable at any amount', () => {
    const g = grant({ financial_limit: null });
    expect(g.financial_limit).toBeNull();
    expect(authorityUsableNow(g)).toBe(true);
  });
});

describe('authorityDisplayState', () => {
  it('active grant within window shows Active', () => {
    expect(authorityDisplayState(grant())).toBe('active');
  });

  it('revoked state dominates even with past expiry', () => {
    const g = grant({ status: 'revoked', valid_until: new Date(Date.now() - 2 * DAY).toISOString() });
    expect(authorityDisplayState(g)).toBe('revoked');
  });
});

describe('authorityCategoryLabel', () => {
  it('renders human-readable labels for known keys', () => {
    expect(authorityCategoryLabel('strategic')).toBe('Strategic');
    expect(authorityCategoryLabel('nonexistent_key')).toBe('nonexistent_key');
  });
});
