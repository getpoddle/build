import { supabase } from './supabase';

export interface OwnershipTransferRequest {
  id: string;
  resource_type: string;
  resource_id: string;
  previous_owner: string;
  successor: string;
  requested_at: string;
  accepted_at: string | null;
  cancelled_at: string | null;
}

// Transfer requests expire 7 days after they are raised (enforced by the
// accept function); this is display-only.
export function transferExpiresAt(requestedAt: string): string {
  return new Date(new Date(requestedAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
}

export function isRequestPending(request: OwnershipTransferRequest): boolean {
  return !request.accepted_at && !request.cancelled_at;
}

export async function fetchPendingTransfer(resourceType: 'organization' | 'workspace', resourceId: string): Promise<OwnershipTransferRequest | null> {
  const { data, error } = await supabase
    .from('ownership_transfer_requests')
    .select('id, resource_type, resource_id, previous_owner, successor, requested_at, accepted_at, cancelled_at')
    .eq('resource_type', resourceType)
    .eq('resource_id', resourceId)
    .is('accepted_at', null)
    .is('cancelled_at', null)
    .gte('requested_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function requestOwnershipTransfer(resourceType: 'organization' | 'workspace', resourceId: string, successor: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_ownership_transfer', {
    p_type: resourceType,
    p_resource: resourceId,
    p_successor: successor,
  });
  if (error) throw error;
  return data as string;
}

export async function acceptOwnershipTransfer(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('accept_ownership_transfer', { p_request: requestId });
  if (error) throw error;
}

export async function cancelOwnershipTransfer(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_ownership_transfer', { p_request: requestId });
  if (error) throw error;
}
