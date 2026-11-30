import { supabase } from './supabase';

export type GatewayOperation = 'download' | 'preview' | 'upload_check';

export interface GatewayResponse {
  ok: boolean;
  mode?: 'stream' | 'signed_url';
  blob?: Blob;
  original_name?: string;
  signed_url?: string;
  error?: string;
}

/**
 * Calls the trusted file-access gateway. The server verifies authentication,
 * workspace membership, resource registration and canonical paths, writes
 * authoritative audit records (access request / authorized / denied /
 * retrieval observed), and either streams the file or issues a short-lived
 * signed URL. No actor identity is sent from the client.
 */
export async function gatewayFileAccess(
  operation: GatewayOperation,
  bucket: string,
  storagePath: string,
  workspaceId: string,
  fileRecordId?: string | null
): Promise<GatewayResponse> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false, error: 'Not signed in' };

  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/file-access-gateway`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        operation,
        bucket,
        storage_path: storagePath,
        workspace_id: workspaceId,
        file_record_id: fileRecordId ?? null,
      }),
    }
  );

  const contentType = response.headers.get('Content-Type') ?? '';
  if (contentType.includes('application/json')) {
    const payload = await response.json().catch(() => ({ error: 'Invalid gateway response' }));
    if (!response.ok) {
      return { ok: false, error: payload?.error ?? 'File access request failed' };
    }
    return payload as GatewayResponse;
  }
  // Binary success: the gateway streamed the file bytes directly.
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: 'File access request failed' }));
    return { ok: false, error: payload?.error ?? 'File access request failed' };
  }
  return { ok: true, mode: 'stream', blob: await response.blob() };
}

/** Download a confidential file through the gateway and return it as a Blob. */
export async function gatewayDownload(
  bucket: string,
  storagePath: string,
  workspaceId: string,
  fileRecordId?: string | null
): Promise<Blob> {
  const result = await gatewayFileAccess('download', bucket, storagePath, workspaceId, fileRecordId);
  if (!result.ok || result.mode !== 'stream' || !result.blob) {
    throw new Error(result.error ?? 'Unable to download this file');
  }
  return result.blob;
}
