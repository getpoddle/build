import { useCallback, useEffect, useState } from 'react';
import { Crown, Loader2, RefreshCw, X, Check, Clock, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  type OwnershipTransferRequest,
  fetchPendingTransfer,
  requestOwnershipTransfer,
  acceptOwnershipTransfer,
  cancelOwnershipTransfer,
  transferExpiresAt,
  isRequestExpired,
} from '../lib/ownershipTransfer';

export type TransferResourceType = 'organization' | 'workspace';

interface TransferSectionProps {
  resourceType: TransferResourceType;
  resourceId: string;
  isOwner: boolean;
  currentUserId: string | null;
  /** Directory of admin/owner candidates the current owner may pick as successor. */
  successors: { user_id: string; label: string }[];
  onTransferred?: () => void;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function OwnershipTransferSection({ resourceType, resourceId, isOwner, currentUserId, successors, onTransferred }: TransferSectionProps) {
  const [pending, setPending] = useState<OwnershipTransferRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [successorId, setSuccessorId] = useState('');
  const [nameMap, setNameMap] = useState<Record<string, string>>({});

  const eligible = successors.filter(s => s.user_id !== currentUserId);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setPending(await fetchPendingTransfer(resourceType, resourceId));
    } catch {
      setLoadError('Could not load ownership transfer status.');
    } finally {
      setLoading(false);
    }
  }, [resourceType, resourceId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const ids = [pending?.previous_owner, pending?.successor].filter((v): v is string => !!v);
    const missing = ids.filter(id => !(id in nameMap));
    if (!missing.length) return;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.from('profiles').select('id, full_name').in('id', missing);
      if (!cancelled && data) {
        setNameMap(prev => {
          const next = { ...prev };
          for (const p of data) next[p.id] = p.full_name || 'Owner';
          return next;
        });
      }
    })();
    return () => { cancelled = true; };
  }, [pending?.previous_owner, pending?.successor, nameMap]);

  async function run(fn: () => Promise<void>) {
    setActing(true);
    setActionError(null);
    try {
      await fn();
      await load();
      onTransferred?.();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Action failed. Please try again.');
    } finally {
      setActing(false);
    }
  }

  const label = resourceType === 'organization' ? 'organization' : 'workspace';

  return (
    <div className="mb-6 p-4" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
      <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2 mb-1" style={{ color: 'var(--app-text-secondary)' }}>
        <Crown className="w-4 h-4" />
        Ownership Transfer
      </h2>
      <p className="text-xs mb-3" style={{ color: 'var(--app-text-muted)' }}>
        Transfers full owner rights for this {label}. Requests expire after 7 days if not accepted.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 py-3 justify-center" style={{ color: 'var(--app-text-secondary)' }}>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span className="text-xs">Loading transfer status…</span>
        </div>
      ) : loadError ? (
        <p className="text-xs" style={{ color: 'var(--negative)' }}>{loadError}</p>
      ) : pending ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 p-3" style={{ background: 'var(--signal-bg, rgba(37,99,235,0.06))', border: '1px solid var(--app-border)' }}>
            <Clock className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--signal)' }} />
            <div className="flex-1 min-w-[12rem] text-xs" style={{ color: 'var(--app-text-primary)' }}>
              <p className="font-semibold">Transfer to {nameMap[pending.successor] || 'an administrator'} is pending acceptance.</p>
              <p style={{ color: 'var(--app-text-secondary)' }}>
                Requested {formatDateTime(pending.requested_at)} · expires {formatDateTime(transferExpiresAt(pending.requested_at))}
              </p>
              {isRequestExpired(pending) && (
                <p className="mt-1" style={{ color: 'var(--caution, #d97706)' }}>
                  This request has expired without being accepted. It stays listed until cancelled — a new transfer cannot be raised while it is unresolved.
                </p>
              )}
            </div>
            {(isOwner || currentUserId === pending.previous_owner) && (
              <button
                type="button"
                disabled={acting}
                className="btn-secondary text-xs flex-shrink-0 disabled:opacity-50"
                onClick={() => void run(() => cancelOwnershipTransfer(pending.id))}
              >
                {acting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                Cancel Request
              </button>
            )}
          </div>
          {currentUserId === pending.successor && !isRequestExpired(pending) && (
            <button
              type="button"
              disabled={acting}
              className="btn-primary text-xs disabled:opacity-50"
              onClick={() => void run(() => acceptOwnershipTransfer(pending.id))}
            >
              {acting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              Accept Ownership
            </button>
          )}
        </div>
      ) : isOwner ? (
        showRequestForm ? (
          <div className="space-y-2">
            {eligible.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--caution)' }}>
                No eligible successor. An administrator of this {label} must be a member before ownership can be transferred.
              </p>
            ) : (
              <>
                <label className="block section-label mb-1">New owner</label>
                <select value={successorId} onChange={e => setSuccessorId(e.target.value)} className="input-modern text-sm">
                  <option value="">Select an eligible successor…</option>
                  {eligible.map(s => <option key={s.user_id} value={s.user_id}>{s.label}</option>)}
                </select>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={acting || !successorId}
                    className="btn-primary text-xs disabled:opacity-50"
                    onClick={() => void run(async () => {
                      await requestOwnershipTransfer(resourceType, resourceId, successorId);
                      setShowRequestForm(false);
                      setSuccessorId('');
                    })}
                  >
                    {acting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Request Transfer
                  </button>
                  <button type="button" className="btn-ghost text-xs" onClick={() => { setShowRequestForm(false); setSuccessorId(''); }}>Cancel</button>
                </div>
              </>
            )}
          </div>
        ) : (
          <button type="button" className="btn-secondary text-xs" onClick={() => setShowRequestForm(true)}>
            Transfer Ownership…
          </button>
        )
      ) : (
        <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
          Only the current owner can start a transfer. If you are the designated successor of a pending request, it will appear here for you to accept.
        </p>
      )}

      {actionError && (
        <p className="mt-2 text-xs flex items-center gap-1" role="alert" style={{ color: 'var(--negative)' }}>
          <AlertTriangle className="w-3.5 h-3.5" />
          {actionError}
        </p>
      )}
    </div>
  );
}
