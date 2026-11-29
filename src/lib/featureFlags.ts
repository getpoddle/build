// Feature flags for capabilities whose backend dependencies are not yet
// deployed/validated. Everything here defaults to false; flipping a flag is a
// deliberate act once its database dependencies are live.
//
// - `authorityGrants` (Phase 3): the organization_authority_grants tables and
//   RPCs are prepared but NOT applied to the production database, so the UI
//   must not present them as operational.
// - Decision Assurance / Decision Exposure (Phase 5) are computed client-side
//   from existing authorized data (decision_policy_evaluations, lifecycles,
//   multi-approvals, outcome plans, financial commitments) — no new backend
//   dependency, so the flags are on.

export const FLAGS = {
  authorityGrants: false,
  decisionAssurance: true,
  decisionExposure: true,
  patternIntelligence: true, // existing Governance Dashboard panel
  decisionInsights: true, // existing user_pattern_intelligence + synthesis data
  outcomeIntelligence: true, // existing outcome plans/metrics/measurements/reviews
} as const;

export type FlagName = keyof typeof FLAGS;
