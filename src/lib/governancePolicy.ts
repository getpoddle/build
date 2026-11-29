import { supabase } from './supabase';

export interface PolicyRequirement {
  code: string;
  label: string;
  satisfied: boolean;
  reason_code: string | null;
  explanation: string;
  sources: string[];
}

export interface PolicyBlocker {
  code: string;
  message: string;
}

export interface AppliedPolicyRef {
  policy_id: string;
  name: string;
  version_number: number;
}

export interface GovernanceEvaluation {
  policies_apply: boolean;
  reason_code?: string;
  applied_policies: AppliedPolicyRef[];
  requirements: PolicyRequirement[];
  blockers: PolicyBlocker[];
  min_independent_approvers: number;
  designated_authorities: string[];
  all_satisfied: boolean;
}

export async function fetchGovernanceEvaluation(workspaceId: string): Promise<GovernanceEvaluation | null> {
  const { data, error } = await supabase.rpc('evaluate_decision_governance_policies', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
  return (data ?? null) as GovernanceEvaluation | null;
}
