import { describe, expect, it } from 'vitest';
import {
  approverEligibility,
  canSubmitDecision,
  ineligibilityLabel,
  submissionReason,
} from '../lib/approverEligibility';

const base = { authorityGrantsEnabled: false, hasAuthorityGrant: false };

describe('submissionReason', () => {
  it('allows workspace owners and admins', () => {
    expect(submissionReason({ ...base, role: 'owner', isDecisionOwner: false })).toBe('eligible_role');
    expect(submissionReason({ ...base, role: 'admin', isDecisionOwner: false })).toBe('eligible_role');
  });

  it('allows domain owners and designated overrides regardless of role', () => {
    expect(submissionReason({ ...base, role: 'member', isDecisionOwner: true })).toBe('eligible_decision_owner');
  });

  it('rejects plain members and non-members', () => {
    expect(submissionReason({ ...base, role: 'member', isDecisionOwner: false })).toBe('not_authorized');
    expect(submissionReason({ ...base, role: null, isDecisionOwner: false })).toBe('not_a_member');
  });
});

describe('canSubmitDecision', () => {
  it('matches the backend submit gate exactly', () => {
    expect(canSubmitDecision({ ...base, role: 'owner', isDecisionOwner: false })).toBe(true);
    expect(canSubmitDecision({ ...base, role: 'member', isDecisionOwner: true })).toBe(true);
    expect(canSubmitDecision({ ...base, role: 'member', isDecisionOwner: false })).toBe(false);
    expect(canSubmitDecision({ ...base, role: null, isDecisionOwner: false })).toBe(false);
  });
});

describe('approverEligibility', () => {
  const opts = (overrides: Partial<Parameters<typeof approverEligibility>[1]> = {}) => ({
    currentUserId: 'u1',
    userId: 'u2',
    requiredAuthorities: [] as string[],
    authorityGrantsEnabled: false,
    ...overrides,
  });

  it('accepts an owner/admin other than the submitter', () => {
    expect(approverEligibility({ role: 'admin' }, opts()).eligible).toBe(true);
  });

  it('flags self, members, and non-members', () => {
    const self = approverEligibility({ role: 'owner' }, opts({ userId: 'u1' }));
    expect(self.eligible).toBe(false);
    expect(self.reasons).toContain('self');
    const member = approverEligibility({ role: 'member' }, opts());
    expect(member.reasons).toContain('role');
    const stranger = approverEligibility({ role: null }, opts());
    expect(stranger.reasons).toContain('membership');
  });

  it('marks designated authorities as policy-required without blocking eligibility', () => {
    const required = approverEligibility({ role: 'admin' }, opts({ requiredAuthorities: ['u2'] }));
    expect(required.eligible).toBe(true);
    expect(required.policyRequired).toBe(true);
    const other = approverEligibility({ role: 'admin' }, opts({ requiredAuthorities: ['u3'] }));
    expect(other.eligible).toBe(true);
    expect(other.policyRequired).toBe(false);
  });

  it('flags missing institutional authority only when grants are enabled', () => {
    expect(approverEligibility({ role: 'admin' }, opts({ authorityGrantsEnabled: true, hasAuthorityGrant: true })).eligible).toBe(true);
    const r = approverEligibility({ role: 'admin' }, opts({ authorityGrantsEnabled: true }));
    expect(r.reasons).toContain('authority_grant');
  });
});

describe('ineligibilityLabel', () => {
  it('maps every reason to a human-readable label', () => {
    expect(ineligibilityLabel('self')).toBe('Cannot approve own decision');
    expect(ineligibilityLabel('role')).toBe('Requires workspace owner or admin role');
    expect(ineligibilityLabel('membership')).toBe('Not a current workspace member');
    expect(ineligibilityLabel('authority_grant')).toBe('Requires a valid institutional authority grant');
  });
});
