import { describe, it, expect } from 'vitest';
import {
  groupExposureByCurrency,
  assessMetricAgainstMeasurement,
  parseOutcomeMetrics,
  type VersionedMetric,
} from '../lib/assuranceLogic';

const metric = (over: Partial<VersionedMetric> = {}): VersionedMetric => ({
  metric_id: 'm1',
  name: 'Adoption',
  measurement_type: 'higher_is_better',
  unit: '%',
  target_value: 80,
  ...over,
});

describe('groupExposureByCurrency', () => {
  const status = new Map([
    ['draft-ws', 'draft'],
    ['review-ws', 'under_review'],
    ['approved-ws', 'approved'],
    ['signed-ws', 'owner_signed_off'],
    ['rejected-ws', 'rejected'],
  ]);

  it('groups per currency and never mixes currencies', () => {
    const groups = groupExposureByCurrency(
      [
        { workspaceId: 'review-ws', amount: '1000', currency: 'USD' },
        { workspaceId: 'approved-ws', amount: '250.5', currency: 'usd' },
        { workspaceId: 'review-ws', amount: '500', currency: 'EUR' },
      ],
      status,
    );
    expect(groups).toHaveLength(2);
    const usd = groups.find(g => g.currency === 'USD')!;
    expect(usd.pendingAmount).toBe(1000);
    expect(usd.pendingCount).toBe(1);
    expect(usd.authorizedAmount).toBe(250.5);
    expect(usd.authorizedCount).toBe(1);
    const eur = groups.find(g => g.currency === 'EUR')!;
    expect(eur.pendingAmount).toBe(500);
    expect(eur.authorizedAmount).toBe(0);
  });

  it('keeps rejected commitments out of pending and authorized totals', () => {
    const groups = groupExposureByCurrency(
      [{ workspaceId: 'rejected-ws', amount: '999', currency: 'USD' }],
      status,
    );
    expect(groups[0].blockedAmount).toBe(999);
    expect(groups[0].blockedCount).toBe(1);
    expect(groups[0].pendingAmount).toBe(0);
    expect(groups[0].authorizedAmount).toBe(0);
  });

  it('treats owner sign-off as authorized', () => {
    const groups = groupExposureByCurrency(
      [{ workspaceId: 'signed-ws', amount: '100', currency: 'GBP' }],
      status,
    );
    expect(groups[0].authorizedAmount).toBe(100);
    expect(groups[0].pendingAmount).toBe(0);
  });

  it('excludes non-numeric and missing-currency rows rather than estimating', () => {
    const groups = groupExposureByCurrency(
      [
        { workspaceId: 'review-ws', amount: 'not-a-number', currency: 'USD' },
        { workspaceId: 'review-ws', amount: '50', currency: '  ' },
      ],
      status,
    );
    expect(groups).toHaveLength(0);
  });
});

describe('assessMetricAgainstMeasurement', () => {
  it('reports unmeasured when no measurement exists', () => {
    const r = assessMetricAgainstMeasurement(metric(), undefined);
    expect(r.assessment).toBe('unmeasured');
  });

  it('handles higher_is_better below and above target', () => {
    expect(assessMetricAgainstMeasurement(metric(), { actual_value: 70, actual_text: null, milestone_completed: null }).assessment).toBe('below');
    expect(assessMetricAgainstMeasurement(metric(), { actual_value: 90, actual_text: null, milestone_completed: null }).assessment).toBe('met');
  });

  it('reverses direction for lower_is_better', () => {
    const m = metric({ measurement_type: 'lower_is_better', target_value: 10, unit: 'h' });
    expect(assessMetricAgainstMeasurement(m, { actual_value: 5, actual_text: null, milestone_completed: null }).assessment).toBe('met');
    expect(assessMetricAgainstMeasurement(m, { actual_value: 15, actual_text: null, milestone_completed: null }).assessment).toBe('below');
  });

  it('checks range membership for target_range', () => {
    const m = metric({ measurement_type: 'target_range', target_min: 10, target_max: 20 });
    expect(assessMetricAgainstMeasurement(m, { actual_value: 15, actual_text: null, milestone_completed: null }).assessment).toBe('met');
    expect(assessMetricAgainstMeasurement(m, { actual_value: 5, actual_text: null, milestone_completed: null }).assessment).toBe('below');
    expect(assessMetricAgainstMeasurement(m, { actual_value: 25, actual_text: null, milestone_completed: null }).assessment).toBe('below');
  });

  it('maps milestone completion deterministically', () => {
    const m = metric({ measurement_type: 'milestone' });
    expect(assessMetricAgainstMeasurement(m, { actual_value: null, actual_text: null, milestone_completed: true }).assessment).toBe('met');
    expect(assessMetricAgainstMeasurement(m, { actual_value: null, actual_text: null, milestone_completed: false }).assessment).toBe('below');
    expect(assessMetricAgainstMeasurement(m, { actual_value: null, actual_text: null, milestone_completed: null }).assessment).toBe('review');
  });

  it('never numerically grades qualitative metrics', () => {
    const m = metric({ measurement_type: 'qualitative' });
    const r = assessMetricAgainstMeasurement(m, { actual_value: null, actual_text: 'Stakeholders satisfied', milestone_completed: null });
    expect(r.assessment).toBe('review');
    expect(r.detail).toBe('Stakeholders satisfied');
  });

  it('flags missing or unsupported data as review, not underperformance', () => {
    expect(assessMetricAgainstMeasurement(metric(), { actual_value: null, actual_text: null, milestone_completed: null }).assessment).toBe('review');
    const m = metric({ target_value: null });
    expect(assessMetricAgainstMeasurement(m, { actual_value: 5, actual_text: null, milestone_completed: null }).assessment).toBe('review');
  });
});

describe('parseOutcomeMetrics', () => {
  it('returns metrics from a versioned content payload', () => {
    const content = { outcome_commitments: { metrics: [metric()] } };
    expect(parseOutcomeMetrics(content)).toHaveLength(1);
  });

  it('returns an empty list for malformed or absent payloads', () => {
    expect(parseOutcomeMetrics(null)).toEqual([]);
    expect(parseOutcomeMetrics({})).toEqual([]);
    expect(parseOutcomeMetrics({ outcome_commitments: { metrics: 'nope' } })).toEqual([]);
  });
});
