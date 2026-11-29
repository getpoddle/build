// Pure deterministic helpers for Decision Assurance and Decision Exposure.
// Kept free of the Supabase client import so unit tests can run in Node
// without a browser environment.

export interface FinancialExposure {
  currency: string;
  pendingAmount: number;
  pendingCount: number;
  authorizedAmount: number;
  authorizedCount: number;
  blockedAmount: number;
  blockedCount: number;
}

export function groupExposureByCurrency(
  commitments: { workspaceId: string; amount: string; currency: string }[],
  decisionStatusById: Map<string, string>,
): FinancialExposure[] {
  const byCurrency = new Map<string, FinancialExposure>();
  for (const c of commitments) {
    const amount = Number(c.amount);
    if (!Number.isFinite(amount)) continue;
    const currency = c.currency.trim().toUpperCase();
    if (!currency) continue;
    const status = decisionStatusById.get(c.workspaceId) ?? '';
    const authorized = status === 'approved' || status === 'owner_signed_off';
    const rejected = status === 'rejected';
    let bucket = byCurrency.get(currency);
    if (!bucket) {
      bucket = {
        currency,
        pendingAmount: 0, pendingCount: 0,
        authorizedAmount: 0, authorizedCount: 0,
        blockedAmount: 0, blockedCount: 0,
      };
      byCurrency.set(currency, bucket);
    }
    if (authorized) {
      bucket.authorizedAmount += amount;
      bucket.authorizedCount += 1;
    } else if (rejected) {
      bucket.blockedAmount += amount;
      bucket.blockedCount += 1;
    } else {
      bucket.pendingAmount += amount;
      bucket.pendingCount += 1;
    }
  }
  return [...byCurrency.values()].sort(
    (a, b) =>
      b.pendingAmount - a.pendingAmount ||
      b.authorizedAmount - a.authorizedAmount ||
      a.currency.localeCompare(b.currency),
  );
}

export interface VersionedMetric {
  metric_id: string;
  name: string;
  measurement_type: string;
  unit?: string;
  target_value?: number | null;
  target_min?: number | null;
  target_max?: number | null;
}

export function parseOutcomeMetrics(content: unknown): VersionedMetric[] {
  const metrics = (content as { outcome_commitments?: { metrics?: unknown } } | null)?.outcome_commitments
    ?.metrics;
  return Array.isArray(metrics) ? (metrics as VersionedMetric[]) : [];
}

/**
 * Mirror of the Decision Record's assessment logic
 * (DecisionOutcomeMeasurements `assess`): measurement-type aware,
 * deterministic, no fabricated aggregate scores.
 */
export function assessMetricAgainstMeasurement(
  metric: VersionedMetric,
  measurement: { actual_value: number | null; actual_text: string | null; milestone_completed: boolean | null } | undefined,
): { assessment: 'met' | 'below' | 'unmeasured' | 'review'; detail: string } {
  if (!measurement) return { assessment: 'unmeasured', detail: 'No recorded result for this version.' };
  if (metric.measurement_type === 'qualitative')
    return { assessment: 'review', detail: measurement.actual_text ?? 'No qualitative result supplied.' };
  if (metric.measurement_type === 'milestone')
    return measurement.milestone_completed === true
      ? { assessment: 'met', detail: 'Milestone completed.' }
      : measurement.milestone_completed === false
        ? { assessment: 'below', detail: 'Milestone not completed.' }
        : { assessment: 'review', detail: 'Missing milestone result.' };
  const actual = measurement.actual_value == null ? NaN : Number(measurement.actual_value);
  const target = metric.target_value == null ? NaN : Number(metric.target_value);
  const min = metric.target_min == null ? NaN : Number(metric.target_min);
  const max = metric.target_max == null ? NaN : Number(metric.target_max);
  const fmt = (n: number) =>
    n.toLocaleString(undefined, { maximumFractionDigits: 8 }) + (metric.unit ? ' ' + metric.unit : '');
  if (
    Number.isFinite(actual) &&
    metric.measurement_type === 'target_range' &&
    Number.isFinite(min) && Number.isFinite(max) && min <= max
  ) {
    if (actual >= min && actual <= max) return { assessment: 'met', detail: 'Within authorized range.' };
    return {
      assessment: 'below',
      detail: actual < min ? `${fmt(min - actual)} below lower bound` : `${fmt(actual - max)} above upper bound`,
    };
  }
  if (
    Number.isFinite(actual) && Number.isFinite(target) &&
    ['higher_is_better', 'lower_is_better'].includes(metric.measurement_type)
  ) {
    const delta = metric.measurement_type === 'higher_is_better' ? actual - target : target - actual;
    if (!Number.isFinite(delta)) return { assessment: 'review', detail: 'Variance cannot be represented.' };
    return delta >= 0
      ? { assessment: 'met', detail: delta === 0 ? 'Matches authorized target.' : `${fmt(Math.abs(delta))} better than target.` }
      : { assessment: 'below', detail: `${fmt(Math.abs(delta))} short of target.` };
  }
  return { assessment: 'review', detail: 'Missing or unsupported measurement or target.' };
}
