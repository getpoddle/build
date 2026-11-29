// Phase 5 — Decision Assurance and Decision Exposure.
//
// Deterministic findings and exposure analytics computed from data the user is
// already authorized to read (Supabase RLS applies to every query). There is no
// findings database: everything is derived on load from existing tables and
// from the persisted outputs of the existing Decision Policy Engine
// (decision_policy_evaluations, written only by the evaluator RPC).
//
// Findings are never fabricated: a finding requires a documented rule below and
// source rows that actually exist. Decisions with no applicable policy and no
// unsatisfied requirements produce no finding. Draft and in-review decisions
// are NEVER reported as violations — prerequisites are labelled as
// prerequisites, never as confirmed exceptions.

import { supabase } from './supabase';
import type { GovernanceEvaluation } from './governancePolicy';
import {
  groupExposureByCurrency,
  parseOutcomeMetrics,
  assessMetricAgainstMeasurement,
  type FinancialExposure,
  type VersionedMetric,
} from './assuranceLogic';

export type AssuranceStatus =
  | 'outstanding_prerequisite'
  | 'pending_authorization'
  | 'authorization_blocker'
  | 'overdue_obligation'
  | 'confirmed_exception'
  | 'evaluation_unavailable';

export const ASSURANCE_STATUS_LABELS: Record<AssuranceStatus, string> = {
  outstanding_prerequisite: 'Outstanding prerequisite',
  pending_authorization: 'Pending authorization',
  authorization_blocker: 'Authorization blocker',
  overdue_obligation: 'Overdue obligation',
  confirmed_exception: 'Confirmed governance exception',
  evaluation_unavailable: 'Evaluation unavailable',
};

export type FindingCategory =
  | 'policy_requirement'
  | 'evidence'
  | 'ownership'
  | 'approval'
  | 'authority_review'
  | 'outcome_review'
  | 'outcome_commitment'
  | 'institutional_authority';

export const FINDING_CATEGORY_LABELS: Record<FindingCategory, string> = {
  policy_requirement: 'Policy requirement',
  evidence: 'Evidence',
  ownership: 'Ownership',
  approval: 'Approval',
  authority_review: 'Authority review',
  outcome_review: 'Outcome review',
  outcome_commitment: 'Outcome commitment',
  institutional_authority: 'Institutional authority',
};

export interface AssuranceFinding {
  /** Deterministic and stable across reloads: decision id + rule. */
  id: string;
  decisionId: string;
  decisionName: string;
  organizationId: string | null;
  organizationName: string | null;
  category: FindingCategory;
  status: AssuranceStatus;
  description: string;
  supportingSource: string;
  policyRef: string | null;
  evaluationMode: 'current' | 'bound' | null;
  evaluatedAt: string | null;
  detectedAt: string;
  accountableOwnerName: string | null;
  recommendedAction: string;
}

export interface DecisionMonitored {
  workspaceId: string;
  name: string;
  decisionStatus: string;
  decisionCategory: string;
  organizationId: string | null;
  approvalCycle: number | null;
  currentVersionId: string | null;
  accountableOwnerName: string | null;
  hasDomainOwner: boolean;
}

export interface AssuranceDataset {
  decisions: DecisionMonitored[];
  findings: AssuranceFinding[];
  evaluations: Map<string, GovernanceEvaluation>;
  unevaluated: { decisionId: string; reason: string }[];
}

export interface AssuranceWorkspaceRef {
  id: string;
  name: string;
  decision_status: string;
  decision_category: string;
  organization_id: string | null;
}

export interface AssuranceOrgRef {
  id: string;
  name: string;
}

export { groupExposureByCurrency, parseOutcomeMetrics, assessMetricAgainstMeasurement };
export type { FinancialExposure, VersionedMetric };

export interface LatestEvaluationRow {
  workspace_id: string;
  result: GovernanceEvaluation;
  created_at: string;
}

export interface DomainOwnerRow {
  workspace_id: string;
  owner_user_id: string | null;
}

async function fetchOwnerNames(userIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await supabase.from('profiles').select('id, full_name, email').in('id', unique);
  if (error) throw error;
  return new Map((data ?? []).map(p => [p.id, p.full_name || p.email || p.id]));
}

/**
 * Load everything the deterministic rules need in a fixed set of batched
 * queries, then evaluate the rules client-side. The persisted evaluation rows
 * (decision_policy_evaluations) are authoritative for policy findings — only
 * the evaluator RPC writes them, so findings can never be fabricated from the
 * client.
 */
export async function loadAssuranceDataset(
  workspaces: AssuranceWorkspaceRef[],
  orgs: AssuranceOrgRef[],
): Promise<AssuranceDataset> {
  const ids = workspaces.map(w => w.id);
  const orgNames = new Map(orgs.map(o => [o.id, o.name]));
  const detectedAt = new Date().toISOString();
  const evaluations = new Map<string, GovernanceEvaluation>();
  const unevaluated: { decisionId: string; reason: string }[] = [];
  const decisions: DecisionMonitored[] = [];
  const findings: AssuranceFinding[] = [];

  if (!ids.length) return { decisions, findings, evaluations, unevaluated };

  const [lifecycles, multiApprovals, commitments, plans, evaluationRows, domainOwnerRows] =
    await Promise.all([
      supabase
        .from('decision_lifecycles')
        .select('workspace_id,status,approval_cycle,current_version_id,approver_user_id')
        .in('workspace_id', ids),
      supabase
        .from('decision_multi_approvals')
        .select('id,workspace_id,approval_cycle,approver_user_id,outcome')
        .in('workspace_id', ids),
      supabase
        .from('decision_financial_commitments')
        .select('id,workspace_id,amount,currency')
        .in('workspace_id', ids),
      supabase
        .from('decision_outcome_plans')
        .select('workspace_id,review_date')
        .in('workspace_id', ids)
        .not('review_date', 'is', null),
      supabase
        .from('decision_policy_evaluations')
        .select('workspace_id,result,created_at')
        .in('workspace_id', ids)
        .order('created_at', { ascending: false }),
      supabase.from('domain_owners').select('workspace_id,owner_user_id').in('workspace_id', ids),
    ]);

  for (const r of [lifecycles, multiApprovals, commitments, plans, evaluationRows, domainOwnerRows]) {
    if (r.error) throw r.error;
  }

  const lifecycleByWs = new Map<
    string,
    { workspace_id: string; status: string; approval_cycle: number | null; current_version_id: string | null; approver_user_id: string | null }
  >();
  for (const row of lifecycles.data ?? []) {
    if (!lifecycleByWs.has(row.workspace_id)) lifecycleByWs.set(row.workspace_id, row);
  }

  const pendingApprovalsByWs = new Map<string, number>();
  for (const row of multiApprovals.data ?? []) {
    const lc = lifecycleByWs.get(row.workspace_id);
    if (lc && row.approval_cycle === lc.approval_cycle && row.outcome === 'pending') {
      pendingApprovalsByWs.set(row.workspace_id, (pendingApprovalsByWs.get(row.workspace_id) ?? 0) + 1);
    }
  }

  const plansByWs = new Map<string, { review_date: string | null }[]>();
  for (const row of plans.data ?? []) {
    const list = plansByWs.get(row.workspace_id) ?? [];
    list.push(row);
    plansByWs.set(row.workspace_id, list);
  }

  const evalByWs = new Map<string, LatestEvaluationRow>();
  for (const row of (evaluationRows.data ?? []) as LatestEvaluationRow[]) {
    if (!evalByWs.has(row.workspace_id)) evalByWs.set(row.workspace_id, row);
  }

  const ownerNames = await fetchOwnerNames(
    (domainOwnerRows.data ?? []).map(d => d.owner_user_id).filter((v): v is string => !!v),
  );

  const addFinding = (f: Omit<AssuranceFinding, 'detectedAt'>) => findings.push({ ...f, detectedAt });

  for (const ws of workspaces) {
    const lc = lifecycleByWs.get(ws.id) as
      | { status: string; approval_cycle: number | null; current_version_id: string | null }
      | undefined;
    const decision: DecisionMonitored = {
      workspaceId: ws.id,
      name: ws.name,
      decisionStatus: ws.decision_status || lc?.status || 'unknown',
      decisionCategory: ws.decision_category || 'uncategorized',
      organizationId: ws.organization_id,
      approvalCycle: lc?.approval_cycle ?? null,
      currentVersionId: lc?.current_version_id ?? null,
      accountableOwnerName: null,
      hasDomainOwner: false,
    };

    const domainOwner = (domainOwnerRows.data ?? []).find(d => d.workspace_id === ws.id && d.owner_user_id);
    if (domainOwner) {
      decision.hasDomainOwner = true;
      decision.accountableOwnerName = ownerNames.get(domainOwner.owner_user_id as string) ?? null;
    }

    decisions.push(decision);

    const evalRow = evalByWs.get(ws.id);
    const evaluation = evalRow?.result ?? null;
    if (evaluation) evaluations.set(ws.id, evaluation);

    const authorized =
      decision.decisionStatus === 'approved' || decision.decisionStatus === 'owner_signed_off';
    const inReview = decision.decisionStatus === 'under_review';
    const isDraft = decision.decisionStatus === 'draft';
    const orgName = ws.organization_id ? orgNames.get(ws.organization_id) ?? null : null;

    // Rule: evaluation unavailable. Evaluation-only gap, never a violation.
    if (ws.organization_id && !evaluation) {
      unevaluated.push({ decisionId: ws.id, reason: 'No policy evaluation result exists for this decision.' });
      addFinding({
        id: `${ws.id}:evaluation_unavailable`,
        decisionId: ws.id,
        decisionName: ws.name,
        organizationId: ws.organization_id,
        organizationName: orgName,
        category: 'policy_requirement',
        status: 'evaluation_unavailable',
        description:
          'No policy evaluation result exists for this decision, so policy requirements cannot be assessed.',
        supportingSource: 'decision_policy_evaluations',
        policyRef: null,
        evaluationMode: null,
        evaluatedAt: null,
        accountableOwnerName: decision.accountableOwnerName,
        recommendedAction: 'Run a policy evaluation from the decision record.',
      });
      continue;
    }

    if (!evaluation) continue;

    // Rule: policy blockers, straight from the engine's own blockers list.
    for (const blocker of evaluation.blockers ?? []) {
      addFinding({
        id: `${ws.id}:blocker:${blocker.code}`,
        decisionId: ws.id,
        decisionName: ws.name,
        organizationId: ws.organization_id,
        organizationName: orgName,
        category: 'policy_requirement',
        status: isDraft || inReview ? 'authorization_blocker' : 'confirmed_exception',
        description: blocker.message,
        supportingSource: 'evaluate_decision_governance_policies → decision_policy_evaluations',
        policyRef:
          evaluation.applied_policies?.map(p => `${p.name} v${p.version_number}`).join(', ') || null,
        evaluationMode: evaluation.evaluation_mode ?? 'current',
        evaluatedAt: evalRow?.created_at ?? null,
        accountableOwnerName: decision.accountableOwnerName,
        recommendedAction:
          blocker.code === 'FINANCIAL_INFO_MISSING'
            ? 'Record the financial commitments required to evaluate the policy threshold.'
            : blocker.code === 'CURRENCY_MISMATCH'
              ? 'Align commitment currencies or adjust the policy threshold.'
              : 'Review the recorded decision data and resubmit if required.',
      });
    }

    // Rule: unsatisfied mandatory policy requirements.
    for (const req of evaluation.requirements ?? []) {
      if (req.satisfied) continue;
      const category: FindingCategory =
        req.code === 'SUPPORTING_EVIDENCE'
          ? 'evidence'
          : req.code === 'ACCOUNTABLE_OWNER'
            ? 'ownership'
            : req.code === 'OUTCOME_COMMITMENTS'
              ? 'outcome_commitment'
              : 'policy_requirement';
      addFinding({
        id: `${ws.id}:requirement:${req.code}`,
        decisionId: ws.id,
        decisionName: ws.name,
        organizationId: ws.organization_id,
        organizationName: orgName,
        category,
        status: isDraft || inReview ? 'outstanding_prerequisite' : 'confirmed_exception',
        description: `${req.label}: ${req.explanation}`,
        supportingSource: 'evaluate_decision_governance_policies → decision_policy_evaluations',
        policyRef: req.sources?.length
          ? req.sources
              .map(s => {
                const applied = evaluation.applied_policies?.find(p => p.policy_id === s);
                return applied ? `${applied.name} v${applied.version_number}` : s;
              })
              .join(', ')
          : null,
        evaluationMode: evaluation.evaluation_mode ?? 'current',
        evaluatedAt: evalRow?.created_at ?? null,
        accountableOwnerName: decision.accountableOwnerName,
        recommendedAction:
          req.code === 'SUPPORTING_EVIDENCE'
            ? 'Attach the required supporting evidence to the decision record.'
            : req.code === 'ACCOUNTABLE_OWNER'
              ? 'Record an accountable owner for this decision category.'
              : req.code === 'OUTCOME_COMMITMENTS'
                ? 'Record the outcome commitments required by the policy.'
                : 'Complete a decision assessment with structured risk signals.',
      });
    }

    // Rule: outstanding mandatory approvals (in-review, pending approvers in
    // the current cycle only). Never applied to drafts.
    if (inReview) {
      const pending = pendingApprovalsByWs.get(ws.id) ?? 0;
      if (pending > 0) {
        addFinding({
          id: `${ws.id}:approval:pending`,
          decisionId: ws.id,
          decisionName: ws.name,
          organizationId: ws.organization_id,
          organizationName: orgName,
          category: 'approval',
          status: 'pending_authorization',
          description: `${pending} required approval${pending === 1 ? '' : 's'} still pending for the current approval cycle.`,
          supportingSource: 'decision_multi_approvals (current approval cycle)',
          policyRef: null,
          evaluationMode: evaluation.evaluation_mode ?? 'current',
          evaluatedAt: evalRow?.created_at ?? null,
          accountableOwnerName: decision.accountableOwnerName,
          recommendedAction: 'Follow up with the designated approvers or reassign.',
        });
      }
    }

    // Rule: overdue outcome reviews — authorized decisions whose plan
    // review_date has passed.
    if (authorized) {
      const wsPlans = plansByWs.get(ws.id) ?? [];
      const overdue = wsPlans.filter(p => p.review_date && Date.parse(p.review_date) < Date.now());
      if (overdue.length > 0) {
        addFinding({
          id: `${ws.id}:outcome_review:overdue`,
          decisionId: ws.id,
          decisionName: ws.name,
          organizationId: ws.organization_id,
          organizationName: orgName,
          category: 'outcome_review',
          status: 'overdue_obligation',
          description:
            overdue.length === 1
              ? `Outcome review overdue since ${new Date(overdue[0].review_date!).toLocaleDateString()}.`
              : `${overdue.length} planned outcome review dates have passed.`,
          supportingSource: 'decision_outcome_plans.review_date',
          policyRef: null,
          evaluationMode: evaluation.evaluation_mode ?? 'current',
          evaluatedAt: evalRow?.created_at ?? null,
          accountableOwnerName: decision.accountableOwnerName,
          recommendedAction: 'Record the outcome review with its assessment and corrective actions.',
        });
      }
    }

    // Rule: authorized decision with no outcome plan at all.
    if (authorized && evaluation.policies_apply && !(plansByWs.get(ws.id) ?? []).length) {
      addFinding({
        id: `${ws.id}:outcome_commitment:missing`,
        decisionId: ws.id,
        decisionName: ws.name,
        organizationId: ws.organization_id,
        organizationName: orgName,
        category: 'outcome_commitment',
        status: 'confirmed_exception',
        description: 'An authorized decision has no outcome plan recorded.',
        supportingSource: 'decision_outcome_plans',
        policyRef: null,
        evaluationMode: evaluation.evaluation_mode ?? 'current',
        evaluatedAt: evalRow?.created_at ?? null,
        accountableOwnerName: decision.accountableOwnerName,
        recommendedAction: 'Record the outcome commitments and review schedule for this decision.',
      });
    }
  }

  // Institutional-authority findings require the Phase 3 backend, which is not
  // deployed; no institutional-authority finding is ever produced while
  // FLAGS.authorityGrants is false.

  return { decisions, findings, evaluations, unevaluated };
}

// ---------------------------------------------------------------------------
// Deterministic unit helpers (pure, unit-testable)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Decision Exposure batch loader
// ---------------------------------------------------------------------------

export interface ExposureCommitment {
  id: string;
  workspaceId: string;
  decisionName: string;
  description: string;
  amount: number | null;
  currency: string;
  assumptions: string | null;
  decisionStatus: string;
}

export interface ExposureMetricRow {
  decisionId: string;
  decisionName: string;
  metric: VersionedMetric;
  assessment: 'met' | 'below' | 'unmeasured' | 'review';
  detail: string;
}

export interface ExposureDataset {
  commitments: ExposureCommitment[];
  currencyGroups: FinancialExposure[];
  metrics: ExposureMetricRow[];
}

/**
 * Batched loader for the Decision Exposure page: recorded financial
 * commitments (grouped per currency, never converted or mixed) and outcome
 * metrics for each decision's current authorized version, assessed with the
 * same measurement-type-aware logic as the Decision Record.
 */
export async function loadExposureDataset(
  workspaces: AssuranceWorkspaceRef[],
  lifecycles: { workspace_id: string; current_version_id: string | null }[],
): Promise<ExposureDataset> {
  const ids = workspaces.map(w => w.id);
  const nameById = new Map(workspaces.map(w => [w.id, w.name]));
  const statusById = new Map(workspaces.map(w => [w.id, w.decision_status]));
  if (!ids.length) return { commitments: [], currencyGroups: [], metrics: [] };

  const [commitments, versionRows, measurements] = await Promise.all([
    supabase
      .from('decision_financial_commitments')
      .select('id,workspace_id,description,amount,currency,assumptions')
      .in('workspace_id', ids)
      .order('id', { ascending: true }),
    supabase
      .from('decision_versions')
      .select('id,workspace_id,content,version_number')
      .in(
        'id',
        lifecycles.map(l => l.current_version_id).filter((v): v is string => !!v),
      ),
    supabase
      .from('decision_outcome_measurements')
      .select('id,version_id,metric_snapshot,actual_value,actual_text,milestone_completed,measured_at,recorded_at')
      .in('workspace_id', ids)
      .order('measured_at', { ascending: false })
      .order('recorded_at', { ascending: false }),
  ]);

  for (const r of [commitments, versionRows, measurements]) if (r.error) throw r.error;

  const versionIdByWs = new Map(
    lifecycles.filter(l => l.current_version_id).map(l => [l.workspace_id, l.current_version_id as string]),
  );

  const rows: ExposureCommitment[] = (commitments.data ?? []).map(c => ({
    id: c.id,
    workspaceId: c.workspace_id,
    decisionName: nameById.get(c.workspace_id) ?? c.workspace_id,
    description: c.description,
    amount: Number.isFinite(Number(c.amount)) ? Number(c.amount) : null,
    currency: (c.currency ?? '').trim().toUpperCase(),
    assumptions: c.assumptions ?? null,
    decisionStatus: statusById.get(c.workspace_id) ?? 'unknown',
  }));

  const metricRows: ExposureMetricRow[] = [];
  for (const v of versionRows.data ?? []) {
    const wsId = v.workspace_id as string;
    if (versionIdByWs.get(wsId) !== v.id) continue; // only the current version
    const decisionStatus = statusById.get(wsId) ?? '';
    if (decisionStatus !== 'approved' && decisionStatus !== 'owner_signed_off') continue;
    const history = (measurements.data ?? []).filter(m => m.version_id === v.id);
    for (const metric of parseOutcomeMetrics(v.content)) {
      const latest = history.find(m => m.metric_snapshot?.metric_id === metric.metric_id);
      const result = assessMetricAgainstMeasurement(metric, latest);
      metricRows.push({
        decisionId: wsId,
        decisionName: nameById.get(wsId) ?? wsId,
        metric,
        assessment: result.assessment,
        detail: result.detail,
      });
    }
  }

  const currencyGroups = groupExposureByCurrency(
    rows.map(c => ({ workspaceId: c.workspaceId, amount: c.amount == null ? 'NaN' : String(c.amount), currency: c.currency })),
    statusById,
  );

  return { commitments: rows, currencyGroups, metrics: metricRows };
}
