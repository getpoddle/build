import { supabase } from './supabase';

/**
 * Client-side fire-and-forget wrapper around the server-controlled
 * file_access_audit logger. The database derives the actor from the session,
 * so caller-supplied identity fields are not accepted here. Failures are
 * logged but never block the user operation that produced the event.
 */
export async function logFileAccess(params: {
  bucket: string;
  action:
    | 'upload'
    | 'download_authorized'
    | 'signed_url_issued'
    | 'replace'
    | 'delete'
    | 'evidence_linked'
    | 'evidence_unlinked'
    | 'access_denied'
    | 'privileged_access';
  authorizationOutcome: 'allowed' | 'denied';
  workspaceId?: string | null;
  resourceId?: string | null;
  details?: Record<string, unknown>;
  purpose?: string | null;
  correlationId?: string | null;
}): Promise<void> {
  try {
    const { error } = await supabase.rpc('log_file_access_client_telemetry', {
      p_bucket: params.bucket,
      p_action: params.action,
      p_authorization_outcome: params.authorizationOutcome,
      p_workspace_id: params.workspaceId ?? null,
      p_resource_id: params.resourceId ?? null,
      p_details: JSON.stringify(params.details ?? {}),
      p_purpose: params.purpose ?? null,
      p_correlation_id: params.correlationId ?? null,
    });
    if (error) {
      console.error('[fileAccessAudit] insert failed', { action: params.action, bucket: params.bucket });
    }
  } catch (e) {
    console.error('[fileAccessAudit] unexpected failure', { action: params.action, bucket: params.bucket });
  }
}
