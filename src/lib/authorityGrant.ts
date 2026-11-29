import { supabase } from './supabase';

export type AuthorityScope = 'financial' | 'non_financial' | 'all';
export type AuthorityStatus = 'active' | 'revoked';

export interface AuthorityGrant {
  id: string;
  organization_id: string;
  grantee_user_id: string;
  authority_title: string;
  scope: AuthorityScope;
  applicable_categories: string[];
  financial_limit: number | null;
  financial_currency: string | null;
  valid_from: string;
  valid_until: string | null;
  status: AuthorityStatus;
  granted_by: string;
  revoked_by: string | null;
  revocation_reason: string | null;
  created_at: string;
}

export interface AuthorityVerification {
  id: string;
  workspace_id: string;
  approval_cycle: number;
  approver_user_id: string;
  grant_id: string;
  policy_id: string;
  policy_version_number: number;
  decision_amount: number | null;
  decision_currency: string | null;
  // Immutable grant snapshot: the exact authority conditions used when the
  // decision was authorized. Later grant amendments never alter these.
  authority_title: string;
  authority_scope: AuthorityScope;
  authority_categories: string[];
  authority_financial_limit: number | null;
  authority_financial_currency: string | null;
  authority_valid_from: string | null;
  authority_valid_until: string | null;
  decision_version_id: string | null;
  outcome: 'verified' | 'failed';
  created_at: string;
}

// Decision categories mirror the shared policy category set.
export const AUTHORITY_CATEGORY_OPTIONS = [
  { key: 'strategic', label: 'Strategic' },
  { key: 'operational', label: 'Operational' },
  { key: 'people', label: 'People' },
  { key: 'financial', label: 'Financial' },
  { key: 'product', label: 'Product' },
  { key: 'other', label: 'Other' },
] as const;

export function authorityCategoryLabel(key: string): string {
  return AUTHORITY_CATEGORY_OPTIONS.find(c => c.key === key)?.label ?? key;
}

// A grant is currently usable only when active and inside its validity
// window. Revoked grants never become usable again.
export function authorityUsableNow(g: AuthorityGrant, now = new Date()): boolean {
  if (g.status !== 'active') return false;
  const from = new Date(g.valid_from);
  if (from.getTime() > now.getTime()) return false;
  if (g.valid_until && new Date(g.valid_until).getTime() <= now.getTime()) return false;
  return true;
}

export type AuthorityDisplayState = 'active' | 'expired' | 'not_yet_valid' | 'revoked';

export function authorityDisplayState(g: AuthorityGrant, now = new Date()): AuthorityDisplayState {
  if (g.status === 'revoked') return 'revoked';
  if (new Date(g.valid_from).getTime() > now.getTime()) return 'not_yet_valid';
  if (g.valid_until && new Date(g.valid_until).getTime() <= now.getTime()) return 'expired';
  return 'active';
}

export async function fetchAuthorityGrants(organizationId: string): Promise<AuthorityGrant[]> {
  const { data, error } = await supabase
    .from('organization_authority_grants')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as AuthorityGrant[];
}
