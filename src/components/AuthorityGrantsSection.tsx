import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Plus, X as XIcon, Landmark, Ban, History } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  fetchAuthorityGrants,
  authorityDisplayState,
  authorityCategoryLabel,
  AUTHORITY_CATEGORY_OPTIONS,
  type AuthorityGrant,
} from '../lib/authorityGrant';
import FeatureGuide from './FeatureGuide';

interface Props {
  organizationId: string;
  canManage: boolean;
  directory: Array<{ user_id: string; label: string }>;
}

interface EditorState {
  grantee: string;
  title: string;
  scope: 'all' | 'financial' | 'non_financial';
  categories: string[];
  useLimit: boolean;
  limit: string;
  currency: string;
  validFrom: string;
  validUntil: string;
}

const emptyEditor: EditorState = {
  grantee: '',
  title: '',
  scope: 'all',
  categories: [],
  useLimit: false,
  limit: '',
  currency: 'USD',
  validFrom: '',
  validUntil: '',
};

const STATE_STYLE: Record<string, { label: string; color: string; background: string }> = {
  active: { label: 'Active', color: '#16a34a', background: 'rgba(22,163,74,0.1)' },
  expired: { label: 'Expired', color: '#d97706', background: 'rgba(217,119,6,0.1)' },
  not_yet_valid: { label: 'Not yet valid', color: '#d97706', background: 'rgba(217,119,6,0.1)' },
  revoked: { label: 'Revoked', color: '#dc2626', background: 'rgba(220,38,38,0.08)' },
};

function formatDate(value: string | null): string {
  if (!value) return '';
  return new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export default function AuthorityGrantsSection({ organizationId, canManage, directory }: Props) {
  const [grants, setGrants] = useState<AuthorityGrant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [historyGrant, setHistoryGrant] = useState<AuthorityGrant | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expiring' | 'expired' | 'revoked'>('all');
  const [history, setHistory] = useState<{ status: string; changed_at: string; actor: string | null; note: string | null } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setGrants(await fetchAuthorityGrants(organizationId));
    } catch {
      setLoadError('Delegation of authority records could not be loaded.');
      setGrants([]);
    }
    setLoading(false);
  }, [organizationId]);

  useEffect(() => { void load(); }, [load]);

  async function handleCreate() {
    if (!editor || busy) return;
    setBusy(true);
    setActionError('');
    const { error } = await supabase.from('organization_authority_grants').insert({
      organization_id: organizationId,
      grantee_user_id: editor.grantee,
      authority_title: editor.title.trim(),
      scope: editor.scope,
      applicable_categories: editor.categories,
      financial_limit: editor.useLimit && editor.limit !== '' ? Number(editor.limit) : null,
      financial_currency: editor.useLimit && editor.limit !== '' ? editor.currency.trim().toUpperCase() : null,
      valid_from: editor.validFrom ? new Date(editor.validFrom).toISOString() : new Date().toISOString(),
      valid_until: editor.validUntil ? new Date(editor.validUntil).toISOString() : null,
    });
    setBusy(false);
    if (error) { setActionError(error.message); return; }
    setEditor(null);
    void load();
  }

  async function handleRevoke(grant: AuthorityGrant) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    const { error } = await supabase.rpc('revoke_authority_grant', {
      p_grant_id: grant.id,
      p_reason: revokeReason.trim(),
    });
    if (error) { setActionError(error.message); return; }
    setConfirmRevoke(null);
    setRevokeReason('');
    void load();
  }

  async function openHistory(grant: AuthorityGrant) {
    setHistoryGrant(grant);
    setHistory(null);
    const { data, error } = await supabase
      .from('decision_authority_verifications')
      .select('id, outcome, decision_amount, decision_currency, created_at')
      .eq('grant_id', grant.id)
      .order('created_at', { ascending: false })
      .limit(25);
    if (error) {
      setHistory({ status: 'error', changed_at: '', actor: null, note: 'Verification history could not be loaded.' });
      return;
    }
    setHistory({
      status: 'ok',
      changed_at: '',
      actor: null,
      note: `${(data ?? []).length} verification records`,
    });
  }

  const nowMs = Date.now();
  const EXPIRING_MS = 30 * 24 * 60 * 60 * 1000;
  const groupOf = (g: AuthorityGrant): 'active' | 'expiring' | 'expired' | 'revoked' => {
    if (g.status === 'revoked') return 'revoked';
    if (g.valid_until !== null && new Date(g.valid_until).getTime() < nowMs) return 'expired';
    if (g.valid_until !== null && new Date(g.valid_until).getTime() - nowMs < EXPIRING_MS) return 'expiring';
    return 'active';
  };

  const visibleGrants = grants.filter(g => {
    if (statusFilter !== 'all' && groupOf(g) !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const granteeLabel = directory.find(d => d.user_id === g.grantee_user_id)?.label ?? '';
    return g.authority_title.toLowerCase().includes(q) || granteeLabel.toLowerCase().includes(q);
  });

  const GROUP_LABELS: Record<string, string> = {
    active: 'Active', expiring: 'Expiring within 30 days', expired: 'Expired', revoked: 'Revoked',
  };
  const GROUP_ORDER = ['active', 'expiring', 'expired', 'revoked'] as const;
  const grouped = GROUP_ORDER
    .map(group => ({ group, items: visibleGrants.filter(g => groupOf(g) === group) }))
    .filter(({ items }) => items.length > 0);

  const label = 'block text-xs font-semibold mb-1';
  const field = 'w-full text-sm px-3 py-2 rounded-lg';
  const inputStyle = { border: '1px solid var(--app-border)', background: 'var(--app-bg)', color: 'var(--app-text-primary)' };

  return (
    <div className="mb-6 p-4" style={{ border: '1px solid var(--app-border)', background: 'var(--app-bg)' }}>
      <div className="mb-3">
        <FeatureGuide guideId="delegation-of-authority" variant="full" />
        <p className="text-xs mt-2" style={{ color: 'var(--app-text-secondary)' }}>
          Authority grants become mandatory authorization requirements when an applicable decision policy requires institutional authority: approvers then cannot record an approval without a valid grant covering the decision.
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-2" style={{ color: 'var(--app-text-secondary)' }}>
          <Landmark className="w-4 h-4" />
          Delegation of Authority {grants.length > 0 && `(${grants.length})`}
        </h2>
        {canManage && !editor && (
          <button
            onClick={() => { setActionError(''); setEditor({ ...emptyEditor }); }}
            className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5"
            style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-primary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            Grant authority
          </button>
        )}
      </div>

      {grants.length > 5 && (
        <div className="flex flex-wrap gap-2 mb-3 items-center">
          <input
            className={field + ' max-w-xs'}
            style={inputStyle}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by title or member"
            aria-label="Search authority grants"
          />
          <select
            className={field}
            style={inputStyle}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="expiring">Expiring within 30 days</option>
            <option value="expired">Expired</option>
            <option value="revoked">Revoked</option>
          </select>
        </div>
      )}

      {loadError && <p className="text-xs mb-3" style={{ color: '#dc2626' }}>{loadError}</p>}
      {actionError && <p className="text-xs mb-3" style={{ color: '#dc2626' }}>{actionError}</p>}

      {!editor && loading && (
        <div className="flex items-center gap-2 py-4 justify-center" style={{ color: 'var(--app-text-secondary)' }}>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span className="text-xs">Loading authority grants...</span>
        </div>
      )}

      {!editor && !loading && grants.length === 0 && (
        <div className="p-4 text-center" style={{ border: '1px dashed var(--app-border)' }}>
          <p className="text-sm font-semibold mb-1" style={{ color: 'var(--app-text-primary)' }}>No authority grants yet</p>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            Define who is empowered to authorize decisions and the limits of their authority. Without grants, approvers only need the eligibility rules already configured on decision policies.
          </p>
          {canManage && (
            <button
              onClick={() => { setActionError(''); setEditor({ ...emptyEditor }); }}
              className="mt-3 text-xs font-bold px-3 py-1.5 text-white"
              style={{ background: 'var(--signal, #2563eb)' }}
            >
              Create the first authority grant
            </button>
          )}
        </div>
      )}

      {!editor && !loading && grants.length > 0 && visibleGrants.length === 0 && (
        <p className="text-xs py-3" style={{ color: 'var(--app-text-secondary)' }}>
          No authority grants match the current search or status filter.
        </p>
      )}

      {!editor && !loading && grouped.map(({ group, items }) => (
        <div key={group} className="space-y-2">
          {(statusFilter === 'all' || grouped.length > 1) && (
            <p className="text-xs font-bold uppercase tracking-wide pt-2" style={{ color: 'var(--app-text-secondary)' }}>
              {GROUP_LABELS[group]} ({items.length})
            </p>
          )}
          {items.map(g => {
            const state = authorityDisplayState(g);
            const style = STATE_STYLE[state];
            const granteeLabel = directory.find(d => d.user_id === g.grantee_user_id)?.label ?? 'Member';
            return (
              <div key={g.id} className="p-3 space-y-2" style={{ background: 'var(--app-border-subtle, rgba(0,0,0,0.03))' }}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold" style={{ color: 'var(--app-text-primary)' }}>
                      {g.authority_title}
                    </p>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--app-text-secondary)' }}>
                      Granted to {granteeLabel} · by {directory.find(d => d.user_id === g.granted_by)?.label ?? 'an owner'} · {formatDate(g.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className="text-xs font-bold px-2 py-1" style={{ color: style.color, background: style.background }}>
                      {style.label}
                    </span>
                    <button onClick={() => void openHistory(g)} className="p-1.5" title="Authority history" aria-label={`Authority history for ${g.authority_title}`}>
                      <History className="w-3.5 h-3.5" style={{ color: 'var(--app-text-secondary)' }} />
                    </button>
                    {canManage && g.status === 'active' && (
                      <button onClick={() => { setConfirmRevoke(g.id); setRevokeReason(''); }} className="p-1.5" title="Revoke authority">
                        <Ban className="w-3.5 h-3.5" style={{ color: '#dc2626' }} />
                      </button>
                    )}
                  </div>
                </div>
                <ul className="text-xs space-y-0.5" style={{ color: 'var(--app-text-secondary)' }}>
                  <li>
                    Scope: {g.scope === 'all' ? 'financial and non-financial decisions' : g.scope === 'financial' ? 'financial decisions only' : 'non-financial decisions only'}
                  </li>
                  <li>Applies to: {g.applicable_categories.length === 0 ? 'all decision categories' : g.applicable_categories.map(authorityCategoryLabel).join(', ')}</li>
                  {g.financial_limit !== null && (
                    <li>Authorization ceiling: {g.financial_limit} {g.financial_currency}</li>
                  )}
                  {g.financial_limit === null && <li>No financial limit configured</li>}
                  <li>Valid from {formatDate(g.valid_from)}{g.valid_until ? ` until ${formatDate(g.valid_until)}` : ' · no expiry date'}</li>
                  {g.status === 'revoked' && (
                    <li style={{ color: '#dc2626' }}>
                      Revoked{g.revocation_reason ? `: ${g.revocation_reason}` : ''}
                    </li>
                  )}
                </ul>
                {confirmRevoke === g.id && (
                  <div className="space-y-2 p-2" style={{ border: '1px solid var(--negative, #dc2626)' }}>
                    <p className="text-xs font-semibold" style={{ color: '#dc2626' }}>
                      Revoking does not delete this record or past authorizations made under it. A reason is required.
                    </p>
                    <input
                      className={field}
                      style={inputStyle}
                      value={revokeReason}
                      onChange={e => setRevokeReason(e.target.value)}
                      placeholder="Reason for revocation (required)"
                      maxLength={300}
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => void handleRevoke(g)}
                        disabled={busy || !revokeReason.trim()}
                        className="text-xs font-bold px-3 py-1.5 text-white disabled:opacity-50"
                        style={{ background: '#dc2626' }}
                      >
                        Confirm revocation
                      </button>
                      <button onClick={() => setConfirmRevoke(null)} className="text-xs font-semibold px-3 py-1.5" style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-secondary)' }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {historyGrant?.id === g.id && history && (
                  <div className="p-2 text-xs space-y-1" style={{ border: '1px solid var(--app-border)' }}>
                    <div className="flex items-center justify-between">
                      <p className="font-semibold" style={{ color: 'var(--app-text-primary)' }}>Authority history</p>
                      <button onClick={() => setHistoryGrant(null)} className="p-1" title="Close history" aria-label="Close history">
                        <XIcon className="w-3 h-3" style={{ color: 'var(--app-text-secondary)' }} />
                      </button>
                    </div>
                    {history.status === 'error'
                      ? <p style={{ color: '#dc2626' }}>{history.note}</p>
                      : <p style={{ color: 'var(--app-text-secondary)' }}>
                          {history.note} recorded when approved decisions used this grant. Revocation and status changes are shown above.
                        </p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {editor && (
        <div className="space-y-3">
          <div>
            <label className={label}>Authority title (required)</label>
            <input className={field} style={inputStyle} value={editor.title} onChange={e => setEditor({ ...editor, title: e.target.value })} placeholder="e.g. Treasurer, Procurement Officer, Budget Holder" />
          </div>
          <div>
            <label className={label}>Authorized member (required)</label>
            <select className={field} style={inputStyle} value={editor.grantee} onChange={e => setEditor({ ...editor, grantee: e.target.value })}>
              <option value="">Select a member…</option>
              {directory.map(d => <option key={d.user_id} value={d.user_id}>{d.label}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>Scope</label>
            <select className={field} style={inputStyle} value={editor.scope} onChange={e => setEditor({ ...editor, scope: e.target.value as EditorState['scope'] })}>
              <option value="all">Financial and non-financial decisions</option>
              <option value="financial">Financial decisions only</option>
              <option value="non_financial">Non-financial decisions only</option>
            </select>
          </div>
          <div>
            <span className={label}>Applies to decision categories</span>
            <div className="flex flex-wrap gap-1.5">
              {AUTHORITY_CATEGORY_OPTIONS.map(c => {
                const checked = editor.categories.includes(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setEditor({ ...editor, categories: checked ? editor.categories.filter(k => k !== c.key) : [...editor.categories, c.key] })}
                    className="text-xs font-semibold px-2.5 py-1.5"
                    style={{
                      border: checked ? '1px solid var(--signal, #2563eb)' : '1px solid var(--app-border)',
                      background: checked ? 'var(--signal-bg, rgba(37,99,235,0.1))' : 'var(--app-bg)',
                      color: 'var(--app-text-primary)',
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--app-text-secondary)' }}>Leave all unselected to cover every category.</p>
          </div>
          <div className="flex items-center gap-2">
            <input id="grant-limit" type="checkbox" checked={editor.useLimit} onChange={e => setEditor({ ...editor, useLimit: e.target.checked })} />
            <label htmlFor="grant-limit" className="text-sm">Financial authorization ceiling</label>
          </div>
          {editor.useLimit && (
            <div className="flex gap-2">
              <div className="flex-1">
                <label className={label}>Maximum amount per decision</label>
                <input className={field} style={inputStyle} type="number" min="0" step="any" value={editor.limit} onChange={e => setEditor({ ...editor, limit: e.target.value })} />
                <p className="text-xs mt-1" style={{ color: 'var(--app-text-secondary)' }}>Leave unchecked to authorize without a financial limit. Amounts are never converted between currencies.</p>
              </div>
              <div className="w-28">
                <label className={label}>Currency</label>
                <input className={field} style={inputStyle} value={editor.currency} maxLength={3} onChange={e => setEditor({ ...editor, currency: e.target.value.toUpperCase() })} />
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className={label}>Valid from</label>
              <input className={field} style={inputStyle} type="date" value={editor.validFrom} onChange={e => setEditor({ ...editor, validFrom: e.target.value })} />
            </div>
            <div className="flex-1">
              <label className={label}>Expiry date (optional)</label>
              <input className={field} style={inputStyle} type="date" value={editor.validUntil} onChange={e => setEditor({ ...editor, validUntil: e.target.value })} />
              <p className="text-xs mt-1" style={{ color: 'var(--app-text-secondary)' }}>After expiry the grant can no longer authorize new decisions; past authorizations are preserved.</p>
            </div>
          </div>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            Multiple grants are never combined: the single highest valid grant must cover the whole decision amount on its own. Currencies are never converted automatically. Grants do not replace workspace approver eligibility.
          </p>
          {actionError && <p className="text-xs" style={{ color: '#dc2626' }}>{actionError}</p>}
          <div className="flex gap-2">
            <button
              onClick={handleCreate}
              disabled={busy || !editor.title.trim() || !editor.grantee}
              className="text-sm font-semibold px-4 py-2 text-white disabled:opacity-50"
              style={{ background: 'var(--signal, #2563eb)' }}
            >
              {busy ? 'Saving…' : 'Grant authority'}
            </button>
            <button
              onClick={() => { setEditor(null); setActionError(''); }}
              disabled={busy}
              className="text-sm font-semibold px-4 py-2"
              style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-secondary)' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
