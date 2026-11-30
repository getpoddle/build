import { supabase } from './supabase';

export interface RetentionPolicy {
  id: string;
  organization_id: string;
  retention_days: number;
  recorded_at: string;
  recorded_by: string | null;
  superseded_at: string | null;
}

export interface LegalHold {
  id: string;
  organization_id: string;
  reason: string;
  created_by: string | null;
  created_at: string;
  released_by: string | null;
  released_at: string | null;
}

export interface RetentionState {
  policies: RetentionPolicy[];
  holds: LegalHold[];
  automatic_deletion_enabled: boolean;
}

export interface RetentionAssessmentRow {
  workspace_id: string;
  lifecycle_status: string | null;
  retention_reference_at: string | null;
  assessment_status: string;
}

export async function fetchRetentionState(organizationId: string): Promise<RetentionState> {
  const { data, error } = await supabase.rpc('manage_organization_retention', {
    p_organization_id: organizationId,
    p_action: 'read',
    p_days: null,
    p_reason: null,
    p_hold_id: null,
  });
  if (error) throw error;
  const payload = (Array.isArray(data) ? data[0] : data) as RetentionState;
  return {
    policies: payload?.policies ?? [],
    holds: payload?.holds ?? [],
    automatic_deletion_enabled: payload?.automatic_deletion_enabled === true,
  };
}

export async function setRetentionPolicy(organizationId: string, days: number): Promise<void> {
  const { error } = await supabase.rpc('manage_organization_retention', {
    p_organization_id: organizationId,
    p_action: 'set_policy',
    p_days: days,
    p_reason: null,
    p_hold_id: null,
  });
  if (error) throw error;
}

export async function createLegalHold(organizationId: string, reason: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('manage_organization_retention', {
    p_organization_id: organizationId,
    p_action: 'create_hold',
    p_days: null,
    p_reason: reason,
    p_hold_id: null,
  });
  if (error) throw error;
  const payload = (Array.isArray(data) ? data[0] : data) as { id?: string | null };
  return payload?.id ?? null;
}

export async function releaseLegalHold(organizationId: string, holdId: string): Promise<void> {
  const { error } = await supabase.rpc('manage_organization_retention', {
    p_organization_id: organizationId,
    p_action: 'release_hold',
    p_days: null,
    p_reason: null,
    p_hold_id: holdId,
  });
  if (error) throw error;
}

export async function assessRetention(organizationId: string): Promise<RetentionAssessmentRow[]> {
  const { data, error } = await supabase.rpc('assess_organization_retention', { p_organization_id: organizationId });
  if (error) throw error;
  return data ?? [];
}

/**
 * Resolves workspace names in one batched query. The workspaces table's RLS
 * lets organization owners/admins read workspaces in their organization, so
 * ids outside that scope are simply absent from the result — callers show
 * "Workspace name unavailable" rather than a guessed name.
 */
export async function fetchWorkspaceNames(workspaceIds: string[]): Promise<Record<string, string | null>> {
  const map: Record<string, string | null> = {};
  if (workspaceIds.length === 0) return map;
  const { data, error } = await supabase
    .from('workspaces')
    .select('id, name')
    .in('id', workspaceIds);
  if (error) throw error;
  for (const id of workspaceIds) map[id] = null;
  for (const row of data ?? []) map[row.id] = row.name || null;
  return map;
}


export const ASSESSMENT_LABELS: Record<string, string> = {
  legal_hold: 'Blocked by an active legal hold',
  policy_not_configured: 'No retention policy configured',
  not_finalized: 'Decision not finalized yet',
  within_retention: 'Within retention period',
  requires_dependency_review: 'Due for review before any deletion',
};
