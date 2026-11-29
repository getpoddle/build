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
  evaluation_mode?: 'current' | 'bound';
  evaluated_at?: string | null;
  applied_policies: AppliedPolicyRef[];
  requirements: PolicyRequirement[];
  blockers: PolicyBlocker[];
  min_independent_approvers: number;
  designated_authorities: string[];
  require_institutional_authority?: boolean;
  financial_total?: number | null;
  financial_currency?: string | null;
  all_satisfied: boolean;
}

export async function fetchGovernanceEvaluation(
  workspaceId: string,
  options?: { approvalCycle?: number | null; bound?: boolean },
): Promise<GovernanceEvaluation | null> {
  const { data, error } = await supabase.rpc('evaluate_decision_governance_policies', {
    p_workspace_id: workspaceId,
    p_approval_cycle: options?.approvalCycle ?? null,
    p_bound: options?.bound ?? false,
  });
  if (error) throw error;
  return (data ?? null) as GovernanceEvaluation | null;
}
