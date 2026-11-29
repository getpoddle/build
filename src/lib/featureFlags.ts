// Feature flags for capabilities whose backend dependencies are not yet
// deployed/validated. Everything here defaults to false; flipping a flag is a
// deliberate act once its database dependencies are live.
//
// - `authorityGrants` (Phase 3): the organization_authority_grants tables and
//   RPCs are prepared but NOT applied to the production database, so the UI
//   must not present them as operational.
// - Decision Assurance / Decision Exposure are Phase 5 capabilities with no
//   backend at all; there are no fake dashboards behind them.

export const FLAGS = {
  authorityGrants: false,
  decisionAssurance: false,
  decisionExposure: false,
  patternIntelligence: true, // existing Governance Dashboard panel
  decisionInsights: true, // existing user_pattern_intelligence + synthesis data
  outcomeIntelligence: true, // existing outcome plans/metrics/measurements/reviews
} as const;

export type FlagName = keyof typeof FLAGS;
