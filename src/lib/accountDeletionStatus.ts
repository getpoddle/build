import { supabase } from './supabase';

/**
 * The scheduled deletion cleanup job is currently suspended, so accounts with a
 * recorded deletion request are never removed automatically. There is no literal
 * ACCOUNT_DELETION_SUSPENDED value in the database — the state is a non-null
 * `profiles.deletion_requested_at` while the cleanup cron is disabled. The
 * constant names the state the same way the product spec does.
 */
export const ACCOUNT_DELETION_SUSPENDED = 'ACCOUNT_DELETION_SUSPENDED' as const;

export const ACCOUNT_DELETION_SUSPENDED_LABEL = 'Deletion requested — automated deletion suspended';

/** True while a deletion request exists and automated deletion is suspended. */
export function isDeletionRequestSuspended(deletionRequestedAt: string | null | undefined): boolean {
  return !!deletionRequestedAt;
}

export function withinRecoveryWindow(deletionRequestedAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!deletionRequestedAt) return false;
  const requested = new Date(deletionRequestedAt).getTime();
  return Number.isFinite(requested) && now - requested < 7 * 24 * 60 * 60 * 1000;
}

/**
 * Maps a failed account-recovery call to user-facing copy. The backend reports
 * a stale or absent request as "No recoverable deletion request"; suspended
 * automation is communicated separately, not as an error.
 */
export function mapRestoreAccountError(errorCode: string | undefined): string {
  if (errorCode === 'No recoverable deletion request') {
    return 'This deletion request is no longer recoverable through the 7-day self-service window. Contact support@poddleme.com for help.';
  }
  return 'Could not restore the account right now. Please try again or contact support@poddleme.com.';
}

/** Requests a deletion for the signed-in user. Returns true only on backend confirmation. */
export async function requestAccountDeletion(accessToken: string): Promise<void> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const res = await fetch(`${supabaseUrl}/functions/v1/request-account-deletion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(typeof json.error === 'string' && json.error ? json.error : 'REQUEST_FAILED');
  }
}

/** Restores the signed-in user's account within the 7-day window. */
export async function restoreAccount(accessToken: string): Promise<void> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const res = await fetch(`${supabaseUrl}/functions/v1/restore-account`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(typeof json.error === 'string' && json.error ? json.error : 'REQUEST_FAILED');
  }
}

/** Narrow shape of `get_own_profile_sensitive` used for deletion status. */
export interface OwnProfileSensitiveRow {
  deletion_requested_at?: string | null;
  subscription_tier?: string | null;
}

export async function fetchOwnSensitiveProfile(): Promise<OwnProfileSensitiveRow | null> {
  const { data, error } = await supabase.rpc('get_own_profile_sensitive').maybeSingle();
  if (error) throw error;
  return (data as OwnProfileSensitiveRow | null) ?? null;
}
