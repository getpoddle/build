// Package B routes are explicit and fail closed until their handlers are validated.
export const PACKAGE_B_CAPABILITIES = [
  "decision_trail", "decision_replay", "decision_ledger", "decision_map",
  "decision_ownership", "decision_assurance", "decision_exposure",
  "delegation_of_authority", "evidence_identification", "evidence_verification",
  "outcome_intelligence", "pattern_intelligence", "governance_reporting",
  "quick_analysis",
] as const;
export type PackageBCapability = typeof PACKAGE_B_CAPABILITIES[number];
const capabilities = new Set<string>(PACKAGE_B_CAPABILITIES);
export function parsePackageBCapability(value: unknown): PackageBCapability | null {
  return typeof value === "string" && capabilities.has(value)
    ? value as PackageBCapability : null;
}
export type CapabilityGrant = {
  account_id: string;
  product_code: string;
  enabled: boolean;
  runtime_ready: boolean;
};
export function permitsPackageBCapability(
  accountId: string, capability: PackageBCapability,
  grants: readonly CapabilityGrant[],
): boolean {
  return accountId.length > 0 && grants.some(g =>
    g.account_id === accountId && g.product_code === capability &&
    g.enabled === true && g.runtime_ready === true);
}
// This helper is not authentication. The gateway must obtain grants from
// trusted server-side credential, contract, quota and licence validation.
