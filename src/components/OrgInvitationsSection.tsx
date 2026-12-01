import { useState, useEffect, useCallback } from 'react';
import { Mail, Copy, X, RefreshCw, Send, Search, Check, AlertTriangle, Clock, CheckCircle, XCircle, RotateCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

interface OrgInvitationsSectionProps {
  organizationId: string;
  canManage: boolean;
  onChanged?: () => void;
}

interface InviteRow {
  id: string;
  invited_email: string;
  token: string;
  role: string;
  invited_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  delivery_status: 'pending' | 'sent' | 'failed' | 'cancelled';
  delivery_attempts: number;
}

interface InviterInfo { full_name: string | null; email: string | null }

const ROLE_LABELS: Record<string, string> = { member: 'Member', admin: 'Admin', owner: 'Owner' };

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function inviteState(inv: InviteRow): 'accepted' | 'cancelled' | 'expired' | 'failed' | 'pending' {
  if (inv.accepted_at) return 'accepted';
  if (inv.delivery_status === 'cancelled') return 'cancelled';
  if (new Date(inv.expires_at) < new Date()) return 'expired';
  if (inv.delivery_status === 'failed') return 'failed';
  return 'pending';
}

export default function OrgInvitationsSection({ organizationId, canManage, onChanged }: OrgInvitationsSectionProps) {
  const { session } = useAuth();
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [inviters, setInviters] = useState<Record<string, InviterInfo>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'accepted' | 'expired'>('all');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const load = useCallback(async (orgId: string) => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: invitesError } = await supabase
        .from('organization_invites')
        .select('id, invited_email, token, role, invited_by, created_at, expires_at, accepted_at, delivery_status, delivery_attempts')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(200);
      if (invitesError) throw invitesError;
      const rows = (data || []) as unknown as InviteRow[];
      setInvites(rows);

      const inviterIds = [...new Set(rows.map(r => r.invited_by).filter((v): v is string => !!v))];
      if (inviterIds.length > 0) {
        const { data: profileRows, error: profilesError } = await supabase
          .from('profiles')
          .select('id, full_name, email')
          .in('id', inviterIds);
        if (profilesError) throw profilesError;
        const map: Record<string, InviterInfo> = {};
        for (const p of profileRows || []) map[p.id] = { full_name: p.full_name, email: p.email };
        setInviters(map);
      } else {
        setInviters({});
      }
    } catch {
      setError('Could not load invitations.');
      setInvites([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(organizationId);
  }, [organizationId, load]);

  function refresh() {
    load(organizationId);
    onChanged?.();
  }

  async function withBusy(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    setNotice(null);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  function inviteUrl(token: string): string {
    return `${window.location.origin}/#join-org/${token}`;
  }

  async function copyLink(token: string) {
    await navigator.clipboard.writeText(inviteUrl(token));
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  }

  function handleSendEmail(inv: InviteRow, retryOfFailed: boolean) {
    withBusy(inv.id, async () => {
      try {
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const res = await fetch(`${supabaseUrl}/functions/v1/send-workspace-invite`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ organization_id: organizationId, emails: [inv.invited_email], role: inv.role }),
        });
        const json = await res.json();
        const result = (json.results || [])[0];
        if (json.error || !result?.success) {
          setError(result?.error || json.error || 'Email delivery failed.');
          return;
        }
        setNotice(retryOfFailed ? 'Email delivery retried.' : 'Invitation sent.');
        setError(null);
        refresh();
      } catch {
        setError('Could not reach the email service. Please try again.');
      }
    });
  }

  function handleResend(inv: InviteRow) {
    withBusy(inv.id, async () => {
      try {
        // Expire the current invite, then create and send a fresh one in one step.
        const { error: expireError } = await supabase
          .from('organization_invites')
          .update({ expires_at: new Date().toISOString() })
          .eq('id', inv.id)
          .is('accepted_at', null);
        if (expireError) throw expireError;

        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const res = await fetch(`${supabaseUrl}/functions/v1/send-workspace-invite`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ organization_id: organizationId, emails: [inv.invited_email], role: inv.role }),
        });
        const json = await res.json();
        const result = (json.results || [])[0];
        if (json.error || !result?.success) {
          setError(result?.error || json.error || 'Could not resend the invitation.');
          return;
        }
        setNotice(`Invitation resent to ${inv.invited_email}.`);
        setError(null);
        refresh();
      } catch {
        setError('Could not resend this invitation. Please try again.');
      }
    });
  }

  function handleRevoke(inv: InviteRow) {
    withBusy(inv.id, async () => {
      const { error: revokeError } = await supabase
        .from('organization_invites')
        .update({ delivery_status: 'cancelled', delivery_updated_at: new Date().toISOString() })
        .eq('id', inv.id)
        .is('accepted_at', null);
      if (revokeError) {
        setError('Could not revoke this invitation.');
        return;
      }
      setNotice(`Invitation to ${inv.invited_email} revoked.`);
      refresh();
    });
  }

  function handleReissue(inv: InviteRow) {
    withBusy(inv.id, async () => {
      try {
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const res = await fetch(`${supabaseUrl}/functions/v1/send-workspace-invite`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ organization_id: organizationId, emails: [inv.invited_email], role: inv.role }),
        });
        const json = await res.json();
        const result = (json.results || [])[0];
        if (json.error || !result?.success) {
          setError(result?.error || json.error || 'Could not reissue this invitation.');
          return;
        }
        setNotice(`Invitation reissued for ${inv.invited_email}.`);
        setError(null);
        refresh();
      } catch {
        setError('Could not reissue this invitation. Please try again.');
      }
    });
  }

  const filtered = invites.filter(inv => {
    const state = inviteState(inv);
    if (statusFilter === 'pending' && state !== 'pending' && state !== 'failed') return false;
    if (statusFilter === 'accepted' && state !== 'accepted') return false;
    if (statusFilter === 'expired' && state !== 'expired' && state !== 'cancelled') return false;
    if (search) {
      const q = search.toLowerCase();
      const inviter = inv.invited_by ? inviters[inv.invited_by] : null;
      const inviterLabel = inviter ? (inviter.full_name || inviter.email || '') : '';
      if (!inv.invited_email.toLowerCase().includes(q) && !inviterLabel.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const stateStyles: Record<string, { label: string; icon: typeof Clock; color: string }> = {
    accepted: { label: 'Accepted', icon: CheckCircle, color: '#16a34a' },
    pending: { label: 'Pending', icon: Clock, color: '#d97706' },
    failed: { label: 'Email failed', icon: AlertTriangle, color: '#dc2626' },
    expired: { label: 'Expired', icon: XCircle, color: '#64748b' },
    cancelled: { label: 'Revoked', icon: XCircle, color: '#64748b' },
  };

  if (!canManage) return null;

  return (
    <div className="mb-6 p-4" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2" style={{ color: 'var(--app-text-secondary)' }}>
          <Mail className="w-4 h-4" />
          Invitations {invites.length > 0 && `(${invites.length})`}
        </h2>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2" style={{ color: 'var(--app-text-muted, var(--app-text-secondary))' }} />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search email or inviter"
              className="text-xs pl-7 pr-2 py-1.5 w-44"
              style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}
            />
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            className="text-xs font-semibold px-2 py-1.5"
            style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)', color: 'var(--app-text-primary)' }}
          >
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="accepted">Accepted</option>
            <option value="expired">Expired / Revoked</option>
          </select>
        </div>
      </div>

      {(error || notice) && (
        <div className="mb-3 text-xs flex items-start gap-1.5" style={{ color: error ? '#dc2626' : '#16a34a' }}>
          {error ? <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" /> : <Check className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />}
          <span>{error || notice}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-4 justify-center" style={{ color: 'var(--app-text-secondary)' }}>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span className="text-xs">Loading invitations...</span>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-xs py-4 text-center" style={{ color: 'var(--app-text-muted, var(--app-text-secondary))' }}>
          {invites.length === 0 ? 'No invitations yet. Use the form above to invite members by email.' : 'No invitations match your search or filter.'}
        </p>
      ) : (
        <div className="space-y-1.5">
          {filtered.map(inv => {
            const state = inviteState(inv);
            const style = stateStyles[state];
            const StateIcon = style.icon;
            const inviter = inv.invited_by ? inviters[inv.invited_by] : null;
            const isExpiredUnresolved = state === 'expired';
            return (
              <div key={inv.id} className="flex items-center gap-3 px-3 py-2.5 flex-wrap" style={{ background: 'var(--app-border-subtle, rgba(0,0,0,0.03))' }}>
                <Mail className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'var(--app-text-muted)' }} />
                <div className="min-w-0 flex-1" style={{ minWidth: 160 }}>
                  <p className="text-sm font-semibold truncate" style={{ color: 'var(--app-text-primary)' }}>{inv.invited_email}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-muted, var(--app-text-secondary))' }}>
                    {ROLE_LABELS[inv.role] || inv.role}
                    {' · '}Invited by {inviter ? (inviter.full_name || inviter.email || 'Unknown') : 'Unknown'}
                    {' · '}{formatDate(inv.created_at)}
                    {isExpiredUnresolved
                      ? ' · Expired — reissue to send a fresh invitation'
                      : state === 'pending' || state === 'failed'
                      ? ` · Expires ${formatDate(inv.expires_at)}`
                      : state === 'accepted'
                      ? ` · Accepted ${inv.accepted_at ? formatDate(inv.accepted_at) : ''}`
                      : ''}
                  </p>
                </div>
                <span
                  className="flex items-center gap-1 text-xs font-bold px-2 py-1 flex-shrink-0"
                  style={{ color: style.color, background: `${style.color}1a` }}
                  title={state === 'pending' ? `Delivery status: ${inv.delivery_status}` : undefined}
                >
                  <StateIcon className="w-3 h-3" />
                  {style.label}
                </span>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => copyLink(inv.token)} className="p-1.5" title="Copy invitation link">
                    {copiedToken === inv.token
                      ? <Check className="w-3.5 h-3.5" style={{ color: '#16a34a' }} />
                      : <Copy className="w-3.5 h-3.5" style={{ color: 'var(--app-text-secondary)' }} />}
                  </button>
                  {(state === 'pending' || state === 'failed') && (
                    <button
                      onClick={() => state === 'failed' ? handleSendEmail(inv, true) : handleResend(inv)}
                      disabled={busyId === inv.id}
                      className="p-1.5 disabled:opacity-50"
                      title={state === 'failed' ? 'Retry failed email delivery' : 'Resend invitation email'}
                    >
                      {state === 'failed' ? <RotateCw className="w-3.5 h-3.5" style={{ color: 'var(--signal, #2563eb)' }} /> : <Send className="w-3.5 h-3.5" style={{ color: 'var(--signal, #2563eb)' }} />}
                    </button>
                  )}
                  {(state === 'pending' || state === 'failed') && (
                    <button onClick={() => handleRevoke(inv)} disabled={busyId === inv.id} className="p-1.5 disabled:opacity-50" title="Revoke pending invitation">
                      <X className="w-3.5 h-3.5" style={{ color: '#dc2626' }} />
                    </button>
                  )}
                  {isExpiredUnresolved && (
                    <button onClick={() => handleReissue(inv)} disabled={busyId === inv.id} className="p-1.5 disabled:opacity-50" title="Reissue expired invitation">
                      <RotateCw className="w-3.5 h-3.5" style={{ color: 'var(--signal, #2563eb)' }} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
