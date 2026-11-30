/*
Frontend mirror of the eligibility rules enforced server-side by the approval
lifecycle functions (decision_lifecycle_action, decision_multi_submit,
decision_multi_action). It exists so the interface reflects — never
independently decides — who may submit and who may be selected as approver.

Backend facts mirrored here (verified against .phase2/fns and live migrations):
- Submission (single/multi/reopen/withdraw/amend): workspace role owner/admin,
  OR the workspace's decision_owner_override_user_id, OR owner/backup owner of
  the workspace's decision_category in domain_owners.
- Approver eligibility (single & multi): workspace role owner/admin. Policy-designated
  authorities must be INCLUDED among multi approvers, but other owner/admins stay valid,
  so designation is a marker, not an eligibility restriction.
- Owner sign-off: workspace role owner only, no other approver available.
- Institutional authority (Delegation of Authority) is pending: FLAGS.authorityGrants
  is false and its grant checks are not live, so it never widens eligibility today.
*/

export interface EligibilityInputs {
  role: string | null;
  isDecisionOwner: boolean;
  authorityGrantsEnabled: boolean;
  hasAuthorityGrant: boolean;
}

export type EligibilityReason =
  | 'eligible_role'
  | 'eligible_decision_owner'
  | 'eligible_authority_grant'
  | 'not_a_member'
  | 'not_authorized';

export function canSubmitDecision(inputs: EligibilityInputs): boolean {
  return submissionReason(inputs) !== 'not_a_member' && submissionReason(inputs) !== 'not_authorized';
}

export function submissionReason(inputs: EligibilityInputs): EligibilityReason {
  if (inputs.authorityGrantsEnabled && inputs.hasAuthorityGrant) return 'eligible_authority_grant';
  if (inputs.isDecisionOwner) return 'eligible_decision_owner';
  if (inputs.role === 'owner' || inputs.role === 'admin') return 'eligible_role';
  return inputs.role === null ? 'not_a_member' : 'not_authorized';
}

export type ApproverEligibilityReason =
  | 'role'
  | 'authority_grant'
  | 'membership'
  | 'self';

export interface ApproverEligibility {
  eligible: boolean;
  reasons: ApproverEligibilityReason[];
  policyRequired: boolean;
}

export function approverEligibility(
  entry: { role: string | null },
  opts: { currentUserId: string; userId: string; requiredAuthorities: string[]; authorityGrantsEnabled: boolean; hasAuthorityGrant?: boolean }
): ApproverEligibility {
  const reasons: ApproverEligibilityReason[] = [];
  if (opts.userId === opts.currentUserId) reasons.push('self');
  if (entry.role === null) reasons.push('membership');
  if (entry.role !== 'owner' && entry.role !== 'admin') reasons.push('role');
  if (opts.authorityGrantsEnabled && !opts.hasAuthorityGrant) reasons.push('authority_grant');
  return {
    eligible: reasons.length === 0,
    reasons,
    policyRequired: opts.requiredAuthorities.includes(opts.userId),
  };
}

export function ineligibilityLabel(reason: ApproverEligibilityReason): string {
  switch (reason) {
    case 'self':
      return 'Cannot approve own decision';
    case 'membership':
      return 'Not a current workspace member';
    case 'role':
      return 'Requires workspace owner or admin role';
    case 'authority_grant':
      return 'Requires a valid institutional authority grant';
  }
}
