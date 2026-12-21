import PlatformInvitations from './PlatformInvitations';
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { Building2, RefreshCw, Save, CheckCircle, AlertTriangle, Plus, FileText, KeyRound, History, Ban, PlayCircle, XCircle } from 'lucide-react';

// ─── Types ──────────────────────────────────────────────────────────────────

interface EnquiryRef {
  id: string;
  company_name: string;
  full_name: string;
  work_email: string;
  status: string;
}

interface OrgOption { id: string; name: string; slug: string }
interface AdminOption { id: string; email: string }

interface EnterpriseAccount {
  id: string;
  legal_company_name: string;
  billing_address: string | null;
  country: string | null;
  primary_contact_name: string | null;
  primary_contact_email: string | null;
  technical_contact_name: string | null;
  technical_contact_email: string | null;
  account_owner: string | null;
  stripe_customer_id: string | null;
  organization_id: string | null;
  source_enquiry_id: string | null;
  status: 'prospect' | 'onboarding' | 'active' | 'paused' | 'churned';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface EnterpriseContract {
  id: string;
  account_id: string;
  contract_value: string | null;
  currency: string;
  start_date: string | null;
  end_date: string | null;
  billing_frequency: 'monthly' | 'quarterly' | 'annual' | 'one_time';
  payment_terms_days: number;
  implementation_fee: string | null;
  pilot_fee: string | null;
  renewal_terms: string | null;
  grace_period_days: number;
  status: 'draft' | 'pending_signature' | 'executed' | 'active' | 'expired' | 'terminated';
  notes: string | null;
}

interface EnterpriseLicence {
  id: string;
  contract_id: string | null;
  account_id: string;
  organization_id: string | null;
  licence_type: 'paid_pilot' | 'full' | 'expansion' | 'demonstration';
  authorized_users: number | null;
  max_workspaces: number | null;
  max_departments: number | null;
  ai_session_limit: number | null;
  governance_capabilities: Record<string, unknown>;
  support_level: 'standard' | 'priority' | 'premium' | 'dedicated';
  access_start: string | null;
  access_end: string | null;
  status: 'pending_activation' | 'active' | 'suspended' | 'expired' | 'terminated';
  notes: string | null;
  activated_at: string | null;
}

interface AuditEntry {
  id: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
  admin_id: string | null;
}

const ACCOUNT_STATUSES: { value: EnterpriseAccount['status']; label: string }[] = [
  { value: 'prospect', label: 'Prospect' },
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'churned', label: 'Churned' },
];

const CONTRACT_STATUSES: { value: EnterpriseContract['status']; label: string }[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'pending_signature', label: 'Pending signature' },
  { value: 'executed', label: 'Executed' },
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'terminated', label: 'Terminated' },
];

const LICENCE_TYPES: { value: EnterpriseLicence['licence_type']; label: string }[] = [
  { value: 'paid_pilot', label: 'Paid pilot licence' },
  { value: 'full', label: 'Full enterprise licence' },
  { value: 'expansion', label: 'Expansion licence' },
  { value: 'demonstration', label: 'Demonstration environment' },
];

const SUPPORT_LEVELS: { value: EnterpriseLicence['support_level']; label: string }[] = [
  { value: 'standard', label: 'Standard' },
  { value: 'priority', label: 'Priority' },
  { value: 'premium', label: 'Premium' },
  { value: 'dedicated', label: 'Dedicated' },
];

const LICENCE_STATUS_LABELS: Record<EnterpriseLicence['status'], string> = {
  pending_activation: 'Pending activation',
  active: 'Active',
  suspended: 'Suspended',
  expired: 'Expired',
  terminated: 'Terminated',
};

const LICENCE_STATUS_STYLES: Record<EnterpriseLicence['status'], { color: string; bg: string }> = {
  pending_activation: { color: '#b45309', bg: 'rgba(245,158,11,0.12)' },
  active: { color: '#15803d', bg: 'rgba(22,163,74,0.10)' },
  suspended: { color: '#92400e', bg: 'rgba(148,163,184,0.15)' },
  expired: { color: '#64748b', bg: 'rgba(100,116,139,0.10)' },
  terminated: { color: '#dc2626', bg: 'rgba(239,68,68,0.08)' },
};

const ENTITLEMENT_STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: 'Active', color: '#15803d', bg: 'rgba(22,163,74,0.10)' },
  grace: { label: 'Grace period', color: '#b45309', bg: 'rgba(245,158,11,0.12)' },
  none: { label: 'No entitlement', color: '#64748b', bg: 'rgba(100,116,139,0.10)' },
};

const USAGE_LIMIT_LABELS: Record<string, string> = {
  authorized_users: 'Licensed users',
  max_workspaces: 'Workspaces',
  max_departments: 'Departments',
  ai_session_limit: 'AI sessions (monthly)',
};

const AUDIT_ACTIONS: Record<string, string> = {
  account_insert: 'Account created',
  account_update: 'Account updated',
  contract_insert: 'Contract created',
  contract_update: 'Contract updated',
  licence_insert: 'Licence created',
  licence_update: 'Licence updated',
  licence_provisioned: 'Licence provisioned (pending activation)',
  licence_activate: 'Licence activated',
  licence_suspend: 'Licence suspended',
  licence_reactivate: 'Licence reactivated',
  licence_renew: 'Licence renewed',
  licence_expand: 'Licence expanded',
  licence_terminate: 'Licence terminated',
};

const inputCls = 'w-full min-w-0 bg-white px-3 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500';

interface EntitlementRow {
  ex_organization_id: string;
  ex_organization_name: string | null;
  ex_account_name: string | null;
  ex_entitlement: EntitlementJson;
}

interface EntitlementJson {
  status?: string;
  in_grace?: boolean;
  source?: string;
  licence_type?: string | null;
  support_level?: string | null;
  authorized_users?: number | null;
  max_workspaces?: number | null;
  max_departments?: number | null;
  ai_session_limit?: number | null;
  capabilities?: string[] | null;
  access_start?: string | null;
  access_end?: string | null;
  grace_period_days?: number | null;
  usage?: {
    period_start?: string;
    current_users?: number;
    reserved_seats?: number;
    current_workspaces?: number;
    ai_sessions_used?: number;
  };
  violations?: Array<{ limit?: string; used?: number; limit_value?: number }>;
}

function usagePercent(used: number | undefined, limit: number | null | undefined): number | null {
  if (limit === null || limit === undefined || limit <= 0 || used === undefined) return null;
  return Math.round((used / limit) * 100);
}

interface AiConsumptionAdmin {
  period_start?: string;
  by_operation?: Record<string, { calls?: number; finalized?: number; reserved?: number; released?: number; failed_pre_cost?: number; failed_post_cost?: number; input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number }>;
  by_model?: Record<string, { calls?: number; input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number }>;
  by_workspace?: Record<string, { calls?: number; estimated_cost_usd?: number }>;
  by_organization?: Array<{ organization_id?: string; calls?: number; input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number }>;
  outcomes?: Record<string, number>;
  infrastructure_failures?: number;
  estimated_total_cost_usd?: number;
}

const AI_OPERATION_LABELS: Record<string, string> = {
  war_room_chat: 'War Room chat',
  war_room_synthesis: 'War Room synthesis',
  voice_transcription: 'Voice transcription',
  live_deliberation: 'Live deliberation',
  quick_analysis: 'Quick analysis',
};

const AI_OUTCOME_LABELS: Record<string, string> = {
  reserved: 'In flight',
  finalized: 'Completed',
  released: 'Released (never ran)',
  failed_pre_cost: 'Failed before provider',
  failed_post_cost: 'Failed after provider',
};

function formatUsd(n: number | undefined | null): string {
  if (n === undefined || n === null) return '—';
  const v = Number(n);
  if (Number.isNaN(v)) return '—';
  return v < 0.01 && v > 0 ? v.toFixed(4) : v.toFixed(2);
}

function formatTokens(n: number | undefined | null): string {
  if (n === undefined || n === null) return '0';
  const v = Number(n);
  if (Number.isNaN(v)) return '0';
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(v);
}

function label<T extends string>(opts: { value: T; label: string }[], v: T | string | null | undefined): string {
  return opts.find(o => o.value === v)?.label ?? String(v ?? '—');
}

function formatMoney(v: string | number | null, currency: string): string {
  if (v === null || v === '') return '—';
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
}

// ─── Component ──────────────────────────────────────────────────────────────

export default function EnterpriseCommercial({initialAccountId,onOpenApi}:{initialAccountId?:string;onOpenApi?:(id:string)=>void}={}) {
  const [accounts, setAccounts] = useState<EnterpriseAccount[]>([]);
  const [contracts, setContracts] = useState<EnterpriseContract[]>([]);
  const [licences, setLicences] = useState<EnterpriseLicence[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryRef[]>([]);
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [admins, setAdmins] = useState<AdminOption[]>([]);

  const [invitationHistory, setInvitationHistory] = useState<Array<{id:string;organization_id:string;invited_email:string;role:string;created_at:string;expires_at:string;accepted_at:string|null;delivery_status:string}>>([]);
  const [historyError, setHistoryError] = useState('');
  const [revoking, setRevoking] = useState<string | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const formatInviteTime = (value: string | null) => value ? new Date(value).toLocaleString(undefined, {year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'}) : '—';
  async function revokeInvitation(id: string) {
    if (!window.confirm('Revoke this invitation? Its link will stop working. The audit record will be retained.')) return;
    setRevoking(id);
    try {
      const {data,error} = await supabase.functions.invoke('send-workspace-invite',{body:{action:'revoke_customer_invitation',invitation_id:id}});
      if (error || data?.success !== true) throw new Error('Revocation failed');
      setInviteInfo(null);
      await refreshInvitations();
    } catch { setHistoryError('Could not revoke invitation. Refresh and retry.'); }
    finally { setRevoking(null); }
  }

  const refreshInvitations = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('send-workspace-invite', { body: { action: 'list_customer_invitations' } });
      if (error || !Array.isArray(data?.invitations)) throw new Error('Unavailable');
      setInvitationHistory(data.invitations);
      setHistoryError('');
    } catch { setHistoryError('Could not load invitation history. Refresh to retry.'); }
  }, []);
  useEffect(() => { void refreshInvitations(); }, [refreshInvitations]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(initialAccountId ?? null);
  const [tab, setTab] = useState<'overview' | 'accounts' | 'onboarding' | 'invitations' | 'contracts' | 'licences' | 'entitlements' | 'audit'>(initialAccountId?'accounts':'overview');
  const [customerSearch,setCustomerSearch]=useState('');
  const [accountSection,setAccountSection]=useState<'details'|'contracts'|'licences'>('details');
  const [entitlements, setEntitlements] = useState<EntitlementRow[]>([]);
  const [aiConsumption, setAiConsumption] = useState<AiConsumptionAdmin | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  // Account drafts
  const [accountDrafts, setAccountDrafts] = useState<Record<string, Partial<EnterpriseAccount>>>({});
  // Org provisioning (invitation-based onboarding)
  const [orgForm, setOrgForm] = useState<{ name: string; account_id: string; admin_email: string } | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{ orgName: string; email: string; token: string } | null>(null);
  const [inviteForm, setInviteForm] = useState<{ organization_id: string; email: string; role: 'admin' | 'member' } | null>(null);
  // Contract editor state (per account)
  const [contractDraft, setContractDraft] = useState<Partial<EnterpriseContract> | null>(null);
  const [editingContractId, setEditingContractId] = useState<string | null>(null);
  // Licence provisioning state (per account)
  const [licenceForm, setLicenceForm] = useState<{
    account_id: string; licence_type: EnterpriseLicence['licence_type']; contract_id: string; organization_id: string;
    authorized_users: string; max_workspaces: string; max_departments: string; ai_session_limit: string;
    support_level: EnterpriseLicence['support_level']; access_start: string; access_end: string; notes: string;
  } | null>(null);
  // Expansion dialog
  const [expandForm, setExpandForm] = useState<{ id: string; authorized_users: string; max_workspaces: string; max_departments: string; ai_session_limit: string } | null>(null);
  const [renewForm, setRenewForm] = useState<{ id: string; months: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [accRes, conRes, licRes, audRes, enqRes, orgRes, admRes, entRes, aiRes] = await Promise.all([
        supabase.from('enterprise_accounts').select('*').order('created_at', { ascending: false }),
        supabase.from('enterprise_contracts').select('*').order('created_at', { ascending: false }),
        supabase.from('enterprise_licences').select('*').order('created_at', { ascending: false }),
        supabase.from('enterprise_commercial_audit').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('enterprise_enquiries').select('id, company_name, full_name, work_email, status').order('created_at', { ascending: false }),
        supabase.rpc('list_organizations_admin'),
        supabase.from('admins').select('id, email').order('email'),
        supabase.rpc('list_enterprise_entitlements_admin'),
        supabase.rpc('get_enterprise_ai_consumption_admin'),
      ]);
      if (accRes.error) throw accRes.error;
      if (conRes.error) throw conRes.error;
      if (licRes.error) throw licRes.error;
      if (audRes.error) throw audRes.error;
      if (entRes.error) throw entRes.error;
      setAccounts((accRes.data ?? []) as EnterpriseAccount[]);
      setContracts((conRes.data ?? []) as EnterpriseContract[]);
      setLicences((licRes.data ?? []) as EnterpriseLicence[]);
      setAudit((audRes.data ?? []) as AuditEntry[]);
      setEntitlements((entRes.data ?? []) as EntitlementRow[]);
      if (!aiRes.error) setAiConsumption((aiRes.data ?? null) as AiConsumptionAdmin | null);
      if (!enqRes.error) setEnquiries((enqRes.data ?? []) as EnquiryRef[]);
      if (!orgRes.error) setOrgs((orgRes.data ?? []) as OrgOption[]);
      if (!admRes.error) setAdmins((admRes.data ?? []) as AdminOption[]);
    } catch {
      setLoadError('Could not load enterprise commercial data. Please refresh to try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const convertedEnquiryIds = new Set(accounts.map(a => a.source_enquiry_id).filter(Boolean));
  const convertibleEnquiries = enquiries.filter(e =>
    ['qualified', 'proposal_sent', 'negotiation', 'closed_won'].includes(e.status) && !convertedEnquiryIds.has(e.id)
  );

  function ownerEmail(adminId: string | null): string {
    return admins.find(a => a.id === adminId)?.email ?? '—';
  }

  function orgName(orgId: string | null): string {
    return orgs.find(o => o.id === orgId)?.name ?? '—';
  }

  async function provisionOrganization() {
    if (!orgForm || !orgForm.name.trim()) return;
    setBusy('org-provision');
    setActionError(null);
    try {
      const { data, error } = await supabase.rpc('provision_enterprise_organization', {
        p_name: orgForm.name.trim(),
        p_account_id: orgForm.account_id || null,
        p_admin_email: orgForm.admin_email.trim() || null,
        p_admin_role: 'admin',
      });
      if (error) throw error;
      const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
      setOrgForm(null);
      await loadAll();
      if (row?.po_invite_token) {
        setInviteInfo({ orgName: row.po_name, email: orgForm.admin_email.trim(), token: row.po_invite_token });
      }
      await refreshInvitations();
      setSavedKey('org-provisioned');
      setTimeout(() => setSavedKey(null), 4000);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '';
      setActionError(msg.includes('Not authorized')
        ? 'You are not authorized to provision organizations.'
        : msg || 'Could not provision the organization. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function sendCustomerInvitation() {
    if (!inviteForm || !inviteForm.email.trim() || busy) return;
    setBusy('org-email');
    setInviteInfo(null);
    setActionError(null);
    setSavedKey(null);
    try {
      const { data, error } = await supabase.functions.invoke('send-workspace-invite', {
        body: { organization_id: inviteForm.organization_id, emails: [inviteForm.email.trim()], role: inviteForm.role, return_link: true },
      });
      const result = data?.results?.[0];
      if (typeof result?.invitation_token === 'string') {
        setInviteInfo({orgName: orgs.find(o=>o.id===inviteForm.organization_id)?.name ?? 'organization', email: inviteForm.email.trim(), token: result.invitation_token});
      }
      if (error || !result?.success) {
        setActionError(data?.results?.[0]?.error || 'Could not send invitation. Check the email service and invitation status before retrying.');
        if (result?.invitation_token) setInviteForm(null);
        await refreshInvitations();
        return;
      }
      setInviteForm(null);
      setSavedKey('org-email-sent');
      await refreshInvitations();
    } catch {
      setActionError('Could not confirm invitation email submission.');
    } finally { setBusy(null); }
  }

  async function inviteOrgAdmin() {
    if (!inviteForm || !inviteForm.email.trim()) return;
    setBusy('org-invite');
    setActionError(null);
    try {
      const { data, error } = await supabase.rpc('provision_org_member_invite', {
        p_organization_id: inviteForm.organization_id,
        p_email: inviteForm.email.trim(),
        p_role: inviteForm.role,
      });
      if (error) throw error;
      const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
      const org = orgs.find(o => o.id === inviteForm.organization_id);
      setInviteForm(null);
      if (row?.ou_token) {
        setInviteInfo({ orgName: org?.name ?? 'organization', email: row.ou_email, token: row.ou_token });
      }
      await loadAll();
      await refreshInvitations();
      setSavedKey('org-invited');
      setTimeout(() => setSavedKey(null), 4000);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '';
      setActionError(msg.includes('Only organization')
        ? 'You are not authorized to invite members to this organization.'
        : msg || 'Could not create the invitation. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function saveAccount(acc: EnterpriseAccount) {
    const draft = accountDrafts[acc.id] ?? {};
    setBusy(`account:${acc.id}`);
    setActionError(null);
    try {
      const { error } = await supabase
        .from('enterprise_accounts')
        .update({ ...draft, updated_at: new Date().toISOString() })
        .eq('id', acc.id);
      if (error) throw error;
      setAccounts(prev => prev.map(a => a.id === acc.id ? { ...a, ...draft } : a));
      setAccountDrafts(prev => { const n = { ...prev }; delete n[acc.id]; return n; });
      setSavedKey(`account:${acc.id}`);
      setTimeout(() => setSavedKey(null), 2000);
    } catch {
      setActionError('Could not save account changes. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function createAccountFromEnquiry(enquiryId: string) {
    const enq = enquiries.find(e => e.id === enquiryId);
    if (!enq) return;
    setBusy(`enquiry:${enquiryId}`);
    setActionError(null);
    try {
      const { data, error } = await supabase
        .from('enterprise_accounts')
        .insert({
          legal_company_name: enq.company_name,
          primary_contact_name: enq.full_name,
          primary_contact_email: enq.work_email,
          country: null,
          source_enquiry_id: enquiryId,
          status: 'onboarding',
        })
        .select('id')
        .single();
      if (error) throw error;
      await loadAll();
      setExpandedId(data?.id ?? null);setAccountSection('details');setTab('accounts');
      setTab('accounts');
    } catch {
      setActionError('Could not create the account. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function saveContract() {
    if (!contractDraft || !contractDraft.account_id) return;
    setBusy('contract');
    setActionError(null);
    try {
      const payload = {
        account_id: contractDraft.account_id,
        contract_value: contractDraft.contract_value || null,
        currency: contractDraft.currency || 'GBP',
        start_date: contractDraft.start_date || null,
        end_date: contractDraft.end_date || null,
        billing_frequency: contractDraft.billing_frequency || 'annual',
        payment_terms_days: Number(contractDraft.payment_terms_days ?? 30) || 0,
        implementation_fee: contractDraft.implementation_fee || null,
        pilot_fee: contractDraft.pilot_fee || null,
        renewal_terms: contractDraft.renewal_terms || null,
        grace_period_days: Number(contractDraft.grace_period_days ?? 0) || 0,
        status: contractDraft.status || 'draft',
        notes: contractDraft.notes || null,
      };
      if (editingContractId) {
        const { error } = await supabase.from('enterprise_contracts').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', editingContractId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('enterprise_contracts').insert(payload);
        if (error) throw error;
      }
      setContractDraft(null);
      setEditingContractId(null);
      await loadAll();
      setSavedKey('contract');
      setTimeout(() => setSavedKey(null), 2000);
    } catch {
      setActionError('Could not save the contract. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function provisionLicence() {
    if (!licenceForm) return;
    setBusy('licence');
    setActionError(null);
    try {
      const { error } = await supabase.rpc('provision_enterprise_licence', {
        p_account_id: licenceForm.account_id,
        p_licence_type: licenceForm.licence_type,
        p_contract_id: licenceForm.contract_id || null,
        p_organization_id: licenceForm.organization_id || null,
        p_authorized_users: licenceForm.authorized_users ? Number(licenceForm.authorized_users) : null,
        p_max_workspaces: licenceForm.max_workspaces ? Number(licenceForm.max_workspaces) : null,
        p_max_departments: licenceForm.max_departments ? Number(licenceForm.max_departments) : null,
        p_ai_session_limit: licenceForm.ai_session_limit ? Number(licenceForm.ai_session_limit) : null,
        p_governance_capabilities: {},
        p_support_level: licenceForm.support_level,
        p_access_start: licenceForm.access_start || null,
        p_access_end: licenceForm.access_end || null,
        p_notes: licenceForm.notes || null,
      });
      if (error) throw error;
      setLicenceForm(null);
      await loadAll();
      setSavedKey('licence');
      setTimeout(() => setSavedKey(null), 2000);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '';
      setActionError(msg.includes('Not authorized')
        ? 'You are not authorized to provision licences.'
        : 'Could not provision the licence. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function licenceAction(licenceId: string, action: 'activate' | 'suspend' | 'reactivate' | 'renew' | 'expand' | 'terminate', extra?: { months?: number; newUsers?: number; newWorkspaces?: number; newDepartments?: number; newAiLimit?: number }) {
    setBusy(`licence:${licenceId}`);
    setActionError(null);
    try {
      const { error } = await supabase.rpc('enterprise_licence_action', {
        p_licence_id: licenceId,
        p_action: action,
        p_months: extra?.months ?? null,
        p_new_authorized_users: extra?.newUsers ?? null,
        p_new_max_workspaces: extra?.newWorkspaces ?? null,
        p_new_max_departments: extra?.newDepartments ?? null,
        p_new_ai_session_limit: extra?.newAiLimit ?? null,
      });
      if (error) throw error;
      setExpandForm(null);
      setRenewForm(null);
      await loadAll();
      setSavedKey(`licence:${licenceId}`);
      setTimeout(() => setSavedKey(null), 2000);
    } catch {
      setActionError('Could not apply the licence action. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  const contractsFor = (accountId: string) => contracts.filter(c => c.account_id === accountId);
  const licencesFor = (accountId: string) => licences.filter(l => l.account_id === accountId);

  // ── Sub-renderers ──

  function renderAiConsumption() {
    if (!aiConsumption) return null;
    const ops = Object.entries(aiConsumption.by_operation ?? {});
    const models = Object.entries(aiConsumption.by_model ?? {});
    const outcomes = Object.entries(aiConsumption.outcomes ?? {});
    return (
      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <p className="text-sm font-bold text-slate-900">AI consumption — {aiConsumption.period_start ?? 'current period'}</p>
          <p className="text-xs text-slate-500">
            Estimated provider cost: <span className="font-bold text-slate-700">${formatUsd(aiConsumption.estimated_total_cost_usd)}</span>
            <span className="text-slate-400"> (internal only — never shown to customers)</span>
          </p>
        </div>

        {aiConsumption.infrastructure_failures !== undefined && aiConsumption.infrastructure_failures > 0 && (
          <div className="mb-3 rounded-lg p-3" style={{ background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.25)' }}>
            <p className="text-xs font-bold uppercase tracking-wide text-red-700 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> Infrastructure failure events this period: {aiConsumption.infrastructure_failures}
            </p>
            <p className="text-xs text-red-600 mt-0.5">Affected users received a retryable message; no unbounded provider spend occurred.</p>
          </div>
        )}

        {ops.length === 0 && models.length === 0 ? (
          <p className="text-sm text-slate-500">No AI consumption recorded yet for this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-400 uppercase tracking-wide">
                  <th className="py-1.5 pr-4 font-semibold">Operation</th>
                  <th className="py-1.5 pr-4 font-semibold">Calls</th>
                  <th className="py-1.5 pr-4 font-semibold">Completed</th>
                  <th className="py-1.5 pr-4 font-semibold">Released</th>
                  <th className="py-1.5 pr-4 font-semibold">Failed pre-cost</th>
                  <th className="py-1.5 pr-4 font-semibold">Failed post-cost</th>
                  <th className="py-1.5 pr-4 font-semibold">Tokens (in / out)</th>
                  <th className="py-1.5 pr-4 font-semibold">Est. cost</th>
                </tr>
              </thead>
              <tbody className="text-slate-700">
                {ops.map(([op, d]) => (
                  <tr key={op} className="border-t border-slate-100">
                    <td className="py-1.5 pr-4 font-semibold">{AI_OPERATION_LABELS[op] ?? op}</td>
                    <td className="py-1.5 pr-4">{d.calls ?? 0}</td>
                    <td className="py-1.5 pr-4">{d.finalized ?? 0}</td>
                    <td className="py-1.5 pr-4">{d.released ?? 0}</td>
                    <td className="py-1.5 pr-4">{d.failed_pre_cost ?? 0}</td>
                    <td className="py-1.5 pr-4">{d.failed_post_cost ?? 0}</td>
                    <td className="py-1.5 pr-4">{formatTokens(d.input_tokens)} / {formatTokens(d.output_tokens)}</td>
                    <td className="py-1.5 pr-4">${formatUsd(d.estimated_cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {models.length > 0 && (
          <p className="text-xs text-slate-500 mt-3">
            Models this period: {models.map(([m, d]) => `${m} (${d.calls ?? 0} calls, ${formatTokens(d.input_tokens)}/${formatTokens(d.output_tokens)} tokens, ${formatUsd(d.estimated_cost_usd)})`).join(' · ')}
          </p>
        )}

        {outcomes.length > 0 && (
          <p className="text-xs text-slate-500 mt-1.5">
            Outcomes: {outcomes.map(([o, n]) => `${AI_OUTCOME_LABELS[o] ?? o}: ${n}`).join(' · ')}
          </p>
        )}
      </div>
    );
  }

  function renderContractEditor(acc: EnterpriseAccount) {
    if (!contractDraft || contractDraft.account_id !== acc.id) return null;
    return (
      <div className="mt-3 p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
          {editingContractId ? 'Edit contract' : 'New contract'}
        </p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Contract value</label>
            <input type="number" min="0" step="0.01" value={contractDraft.contract_value ?? ''} onChange={e => setContractDraft({ ...contractDraft, contract_value: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Currency</label>
            <select value={contractDraft.currency ?? 'GBP'} onChange={e => setContractDraft({ ...contractDraft, currency: e.target.value })} className={inputCls}>
              {['GBP', 'USD', 'EUR'].map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Start date</label>
            <input type="date" value={contractDraft.start_date ?? ''} onChange={e => setContractDraft({ ...contractDraft, start_date: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">End date</label>
            <input type="date" value={contractDraft.end_date ?? ''} onChange={e => setContractDraft({ ...contractDraft, end_date: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Billing frequency</label>
            <select value={contractDraft.billing_frequency ?? 'annual'} onChange={e => setContractDraft({ ...contractDraft, billing_frequency: e.target.value as EnterpriseContract['billing_frequency'] })} className={inputCls}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
              <option value="one_time">One time</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Payment terms (days)</label>
            <input type="number" min="0" value={contractDraft.payment_terms_days ?? 30} onChange={e => setContractDraft({ ...contractDraft, payment_terms_days: Number(e.target.value) })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Implementation fee</label>
            <input type="number" min="0" step="0.01" value={contractDraft.implementation_fee ?? ''} onChange={e => setContractDraft({ ...contractDraft, implementation_fee: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Pilot fee</label>
            <input type="number" min="0" step="0.01" value={contractDraft.pilot_fee ?? ''} onChange={e => setContractDraft({ ...contractDraft, pilot_fee: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Grace period (days)</label>
            <input type="number" min="0" value={contractDraft.grace_period_days ?? 0} onChange={e => setContractDraft({ ...contractDraft, grace_period_days: Number(e.target.value) })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Status</label>
            <select value={contractDraft.status ?? 'draft'} onChange={e => setContractDraft({ ...contractDraft, status: e.target.value as EnterpriseContract['status'] })} className={inputCls}>
              {CONTRACT_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Renewal terms</label>
            <textarea rows={2} maxLength={2000} value={contractDraft.renewal_terms ?? ''} onChange={e => setContractDraft({ ...contractDraft, renewal_terms: e.target.value })} className={`${inputCls} resize-none`} placeholder="e.g. auto-renew for 12 months unless terminated with 90 days notice" />
          </div>
        </div>
        <button onClick={saveContract} disabled={busy === 'contract'} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition-all hover:opacity-90 disabled:opacity-50" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
        {busy === 'contract' ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" /> : savedKey === 'contract' ? <CheckCircle className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
          Save contract
        </button>
      </div>
    );
  }

  function renderLicenceForm(acc: EnterpriseAccount) {
    if (!licenceForm || licenceForm.account_id !== acc.id) return null;
    const accountContracts = contractsFor(acc.id);
    return (
      <div className="mt-3 p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Provision licence</p>
        <p className="text-xs text-amber-700 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
          The licence is created in a pending state and does not grant access until you explicitly activate it.
        </p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Licence type</label>
            <select value={licenceForm.licence_type} onChange={e => setLicenceForm({ ...licenceForm, licence_type: e.target.value as EnterpriseLicence['licence_type'] })} className={inputCls}>
              {LICENCE_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Support level</label>
            <select value={licenceForm.support_level} onChange={e => setLicenceForm({ ...licenceForm, support_level: e.target.value as EnterpriseLicence['support_level'] })} className={inputCls}>
              {SUPPORT_LEVELS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Linked contract</label>
            <select value={licenceForm.contract_id} onChange={e => setLicenceForm({ ...licenceForm, contract_id: e.target.value })} className={inputCls}>
              <option value="">None</option>
              {accountContracts.map(c => <option key={c.id} value={c.id}>{formatMoney(c.contract_value, c.currency)} · {label(CONTRACT_STATUSES, c.status)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Mapped organization</label>
            <select value={licenceForm.organization_id} onChange={e => setLicenceForm({ ...licenceForm, organization_id: e.target.value })} className={inputCls}>
              <option value="">Not mapped yet</option>
              {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Authorized users</label>
            <input type="number" min="1" value={licenceForm.authorized_users} onChange={e => setLicenceForm({ ...licenceForm, authorized_users: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Max workspaces</label>
            <input type="number" min="1" value={licenceForm.max_workspaces} onChange={e => setLicenceForm({ ...licenceForm, max_workspaces: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Max departments / business units</label>
            <input type="number" min="1" value={licenceForm.max_departments} onChange={e => setLicenceForm({ ...licenceForm, max_departments: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">AI session limit per period</label>
            <input type="number" min="0" value={licenceForm.ai_session_limit} onChange={e => setLicenceForm({ ...licenceForm, ai_session_limit: e.target.value })} className={inputCls} placeholder="Empty = contractual default" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Access start</label>
            <input type="date" value={licenceForm.access_start} onChange={e => setLicenceForm({ ...licenceForm, access_start: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Access end</label>
            <input type="date" value={licenceForm.access_end} onChange={e => setLicenceForm({ ...licenceForm, access_end: e.target.value })} className={inputCls} />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Notes</label>
            <textarea rows={2} maxLength={2000} value={licenceForm.notes} onChange={e => setLicenceForm({ ...licenceForm, notes: e.target.value })} className={`${inputCls} resize-none`} />
          </div>
        </div>
        <button onClick={provisionLicence} disabled={busy === 'licence'} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition-all hover:opacity-90 disabled:opacity-50" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
          {busy === 'licence' ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
          Provision licence
        </button>
      </div>
    );
  }

  function renderExpandForm(lic: EnterpriseLicence) {
    if (!expandForm || expandForm.id !== lic.id) return null;
    return (
      <div className="mt-3 p-3 rounded-lg border border-slate-200 bg-white space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Expand entitlements</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {([
            ['authorized_users', 'Users'], ['max_workspaces', 'Workspaces'],
            ['max_departments', 'Departments'], ['ai_session_limit', 'AI sessions'],
          ] as const).map(([field, lbl]) => (
            <div key={field}>
              <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">{lbl}</label>
              <input type="number" min="1" value={expandForm[field]} onChange={e => setExpandForm({ ...expandForm, [field]: e.target.value })} className={`${inputCls} text-xs`} />
            </div>
          ))}
        </div>
        <button
          onClick={() => licenceAction(lic.id, 'expand', {
            newUsers: expandForm.authorized_users ? Number(expandForm.authorized_users) : undefined,
            newWorkspaces: expandForm.max_workspaces ? Number(expandForm.max_workspaces) : undefined,
            newDepartments: expandForm.max_departments ? Number(expandForm.max_departments) : undefined,
            newAiLimit: expandForm.ai_session_limit ? Number(expandForm.ai_session_limit) : undefined,
          })}
          disabled={busy === `licence:${lic.id}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
        >
          <Save className="w-3 h-3" /> Apply expansion
        </button>
      </div>
    );
  }

  function renderRenewForm(lic: EnterpriseLicence) {
    if (!renewForm || renewForm.id !== lic.id) return null;
    return (
      <div className="mt-3 p-3 rounded-lg border border-slate-200 bg-white space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Renew licence</p>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">Renewal period (months)</label>
          <input type="number" min="1" max="60" value={renewForm.months} onChange={e => setRenewForm({ ...renewForm, months: e.target.value })} className={`${inputCls} text-xs`} />
        </div>
        <button
          onClick={() => licenceAction(lic.id, 'renew', { months: Number(renewForm.months) || 0 })}
          disabled={busy === `licence:${lic.id}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
        >
          <PlayCircle className="w-3 h-3" /> Renew
        </button>
      </div>
    );
  }

  function renderLicenceRow(lic: EnterpriseLicence) {
    const style = LICENCE_STATUS_STYLES[lic.status];
    const canActivate = lic.status === 'pending_activation';
    const canSuspend = lic.status === 'active';
    const canReactivate = lic.status === 'suspended' || lic.status === 'expired';
    const canExpand = ['active', 'suspended', 'pending_activation'].includes(lic.status);
    const canRenew = ['active', 'expired', 'suspended'].includes(lic.status);
    return (
      <div key={lic.id} className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-slate-900">{label(LICENCE_TYPES, lic.licence_type)}</span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ color: style.color, background: style.bg }}>
                {LICENCE_STATUS_LABELS[lic.status]}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {lic.authorized_users ?? '—'} users · {lic.max_workspaces ?? '—'} workspaces · {lic.max_departments ?? '—'} departments · AI: {lic.ai_session_limit ?? 'contractual'} · support {label(SUPPORT_LEVELS, lic.support_level)}
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              Access: {lic.access_start ?? '—'} → {lic.access_end ?? 'no end'} · org: {lic.organization_id ? orgName(lic.organization_id) : 'not mapped'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {canActivate && (
              <button onClick={() => licenceAction(lic.id, 'activate')} disabled={busy === `licence:${lic.id}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-green-600 hover:bg-green-700 disabled:opacity-50">
                <KeyRound className="w-3 h-3" /> Activate
              </button>
            )}
            {canSuspend && (
              <button onClick={() => licenceAction(lic.id, 'suspend')} disabled={busy === `licence:${lic.id}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-50">
                <Ban className="w-3 h-3" /> Suspend
              </button>
            )}
            {canReactivate && (
              <button onClick={() => licenceAction(lic.id, 'reactivate')} disabled={busy === `licence:${lic.id}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
                <PlayCircle className="w-3 h-3" /> Reactivate
              </button>
            )}
            {canExpand && (
              <button onClick={() => setExpandForm(expandForm?.id === lic.id ? null : { id: lic.id, authorized_users: String(lic.authorized_users ?? ''), max_workspaces: String(lic.max_workspaces ?? ''), max_departments: String(lic.max_departments ?? ''), ai_session_limit: String(lic.ai_session_limit ?? '') })} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-700 border border-blue-200 hover:bg-blue-50">
                <Plus className="w-3 h-3" /> Expand
              </button>
            )}
            {canRenew && (
              <button onClick={() => setRenewForm(renewForm?.id === lic.id ? null : { id: lic.id, months: '12' })} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-700 border border-slate-300 hover:bg-slate-50">
                <History className="w-3 h-3" /> Renew
              </button>
            )}
            {lic.status !== 'terminated' && (
              <button onClick={() => { if (window.confirm('Terminate this licence? Customer access under this licence ends.')) licenceAction(lic.id, 'terminate'); }} disabled={busy === `licence:${lic.id}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-red-600 border border-red-200 hover:bg-red-50 disabled:opacity-50">
                <XCircle className="w-3 h-3" /> Terminate
              </button>
            )}
          </div>
        </div>
        {renderExpandForm(lic)}
        {renderRenewForm(lic)}
      </div>
    );
  }

  function renderAccount(acc: EnterpriseAccount) {
    const draft = accountDrafts[acc.id] ?? {};
    const merged = { ...acc, ...draft };
    const isExpanded = expandedId === acc.id;
    const accContracts = contractsFor(acc.id);
    const accLicences = licencesFor(acc.id);
    return (
      <div key={acc.id} className="rounded-xl p-4 border border-slate-200 bg-white">
        <button aria-expanded={isExpanded} onClick={() => {setExpandedId(isExpanded ? null : acc.id);setAccountSection('details');}} className="text-left w-full">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="font-bold text-slate-900 text-sm">{acc.legal_company_name}</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full capitalize" style={{ background: 'rgba(37,99,235,0.08)', color: '#2563eb' }}>
              {acc.status}
            </span>
            {accLicences.some(l => l.status === 'active') && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: 'rgba(22,163,74,0.10)', color: '#15803d' }}>Licenced</span>
            )}
          </div>
          <p className="text-xs text-slate-600">
            {acc.primary_contact_name ?? '—'} · {acc.primary_contact_email ?? '—'} · {acc.country ?? '—'}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Owner {ownerEmail(acc.account_owner)} · org: {acc.organization_id ? orgName(acc.organization_id) : 'not mapped'}
            {acc.stripe_customer_id ? ` · Stripe ${acc.stripe_customer_id}` : ' · no Stripe reference yet'}
          </p>
        </button>

        {isExpanded && (
          <div className="mt-4 pt-4 border-t border-slate-100 space-y-5">
            {onOpenApi&&<button type="button" disabled={busy!==null} className="rounded-lg bg-violet-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={()=>onOpenApi(acc.id)}>Configure API access</button>}
            <nav aria-label="Customer sections" className="flex flex-wrap gap-2">{([['details','Customer details'],['contracts','Contracts'],['licences','Licences']] as const).map(([id,title])=><button key={id} disabled={busy!==null} aria-current={accountSection===id?'page':undefined} onClick={()=>setAccountSection(id)} className={'rounded-lg px-3 py-2 text-sm '+(accountSection===id?'bg-violet-100 text-violet-900':'bg-slate-100')}>{title}</button>)}</nav>
            <div className="grid gap-2 sm:grid-cols-3 text-sm">{[['Organization',acc.organization_id?'Linked':'Not linked'],['Active contract',accContracts.some(c=>c.status==='active')?'Recorded':'Missing'],['Active licence',accLicences.some(l=>l.status==='active')?'Recorded':'Missing']].map(([title,value])=><div key={title} className="rounded-lg border p-3"><p className="text-slate-500">{title}</p><strong>{value}</strong></div>)}</div>
            {accountSection==='details'&&<div className="space-y-3">
            {/* Account editor */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Legal company name</label>
                <input value={merged.legal_company_name} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], legal_company_name: e.target.value } }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Account status</label>
                <select value={merged.status} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], status: e.target.value as EnterpriseAccount['status'] } }))} className={inputCls}>
                  {ACCOUNT_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Primary commercial contact</label>
                <input value={merged.primary_contact_name ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], primary_contact_name: e.target.value } }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Primary contact email</label>
                <input type="email" value={merged.primary_contact_email ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], primary_contact_email: e.target.value } }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Technical contact</label>
                <input value={merged.technical_contact_name ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], technical_contact_name: e.target.value } }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Technical contact email</label>
                <input type="email" value={merged.technical_contact_email ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], technical_contact_email: e.target.value } }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Billing address</label>
                <textarea rows={2} value={merged.billing_address ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], billing_address: e.target.value } }))} className={`${inputCls} resize-none`} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Country</label>
                <input value={merged.country ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], country: e.target.value } }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Account owner (sales)</label>
                <select value={merged.account_owner ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], account_owner: e.target.value || null } }))} className={inputCls}>
                  <option value="">Unassigned</option>
                  {admins.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Stripe customer reference (Phase 3)</label>
                <input value={merged.stripe_customer_id ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], stripe_customer_id: e.target.value || null } }))} placeholder="cus_..." className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Mapped organization</label>
                <select value={merged.organization_id ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], organization_id: e.target.value || null } }))} className={inputCls}>
                  <option value="">Not mapped</option>
                  {orgs.map(o => <option key={o.id} value={o.id}>{o.name} ({o.slug})</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Internal notes</label>
                <textarea rows={2} maxLength={5000} value={merged.notes ?? ''} onChange={e => setAccountDrafts(p => ({ ...p, [acc.id]: { ...p[acc.id], notes: e.target.value } }))} className={`${inputCls} resize-none`} />
              </div>
            </div>
            <button onClick={() => saveAccount(acc)} disabled={busy === `account:${acc.id}`} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition-all hover:opacity-90 disabled:opacity-50" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
              {busy === `account:${acc.id}` ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" /> : savedKey === `account:${acc.id}` ? <CheckCircle className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {savedKey === `account:${acc.id}` ? 'Saved' : 'Save account'}
            </button>

            </div>}
            {accountSection==='details'&&<button className="text-sm font-medium text-violet-700" onClick={()=>{if(acc.organization_id){setInviteForm({organization_id:acc.organization_id,email:'',role:'admin'});setTab('invitations');}else{setOrgForm({name:acc.legal_company_name,account_id:acc.id,admin_email:''});setTab('onboarding');}}}>{acc.organization_id?'Manage customer invitations':'Link a customer organization'}</button>}
            {/* Invitations */}
            {accountSection==='details' && acc.organization_id && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Invite employees</p>
                  <button
                    onClick={() => setInviteForm({ organization_id: acc.organization_id!, email: '', role: 'member' })}
                    className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700"
                  >
                    <Plus className="w-3.5 h-3.5" /> New invitation
                  </button>
                </div>
                {inviteForm && inviteForm.organization_id === acc.organization_id && (
                  <div className="mb-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input type="email" value={inviteForm.email} onChange={e => setInviteForm({ ...inviteForm, email: e.target.value })} placeholder="employee@company.com" className={`${inputCls} sm:col-span-2`} />
                      <select value={inviteForm.role} onChange={e => setInviteForm({ ...inviteForm, role: e.target.value as 'admin' | 'member' })} className={inputCls}>
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                    <button onClick={sendCustomerInvitation} disabled={busy !== null || !inviteForm.email.trim()} className="ml-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
                      {busy === 'org-email' ? 'Sending…' : 'Send invitation email'}
                    </button>
                    <button onClick={inviteOrgAdmin} disabled={busy === 'org-invite' || !inviteForm.email.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50">
                      {busy === 'org-invite' ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                      Create link only
                    </button>
                  </div>
                )}
                <p className="text-xs text-slate-400">Invitations are single-use, email-bound and expire after 7 days. Share the generated link securely with the recipient.</p>
              </div>
            )}

            {/* Contracts */}
            {accountSection==='contracts'&&<div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" /> Contracts ({accContracts.length})</p>
                <button
                  onClick={() => { setEditingContractId(null); setContractDraft({ account_id: acc.id, status: 'draft', currency: 'GBP', billing_frequency: 'annual', payment_terms_days: 30, grace_period_days: 0 }); }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700"
                >
                  <Plus className="w-3.5 h-3.5" /> New contract
                </button>
              </div>
              {renderContractEditor(acc)}
              {accContracts.length === 0 && !contractDraft && <p className="text-xs text-slate-400">No contracts yet.</p>}
              <div className="space-y-2">
                {accContracts.map(c => (
                  <div key={c.id} className="rounded-lg border border-slate-200 p-3 flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{formatMoney(c.contract_value, c.currency)} <span className="text-xs font-normal text-slate-500">· {label(CONTRACT_STATUSES, c.status)}</span></p>
                      <p className="text-xs text-slate-500">
                        {c.start_date ?? '—'} → {c.end_date ?? '—'} · {label([{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'annual', label: 'Annual' }, { value: 'one_time', label: 'One time' }], c.billing_frequency)} · {c.payment_terms_days}-day terms · grace {c.grace_period_days}d
                        {c.implementation_fee ? ` · impl. ${formatMoney(c.implementation_fee, c.currency)}` : ''}{c.pilot_fee ? ` · pilot ${formatMoney(c.pilot_fee, c.currency)}` : ''}
                      </p>
                      {c.renewal_terms && <p className="text-xs text-slate-400 mt-0.5">Renewal: {c.renewal_terms}</p>}
                    </div>
                    <button
                      onClick={() => { setEditingContractId(c.id); setContractDraft({ ...c, contract_value: c.contract_value ?? '', implementation_fee: c.implementation_fee ?? '', pilot_fee: c.pilot_fee ?? '', renewal_terms: c.renewal_terms ?? '', notes: c.notes ?? '' }); }}
                      className="text-xs font-bold text-blue-600 hover:text-blue-700"
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </div>
            </div>

            }
            {/* Licences */}
            {accountSection==='licences'&&<div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" /> Licences ({accLicences.length})</p>
                <button
                  onClick={() => setLicenceForm({ account_id: acc.id, licence_type: 'full', contract_id: '', organization_id: acc.organization_id ?? '', authorized_users: '', max_workspaces: '', max_departments: '', ai_session_limit: '', support_level: 'standard', access_start: '', access_end: '', notes: '' })}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Provision licence
                </button>
              </div>
              {renderLicenceForm(acc)}
              {accLicences.length === 0 && !licenceForm && <p className="text-xs text-slate-400">No licences yet.</p>}
              <div className="space-y-2">
                {accLicences.map(renderLicenceRow)}
              </div>
            </div>}
          </div>
        )}
      </div>
    );
  }

  // ── Main render ──

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-5 min-w-0">
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'rgba(37,99,235,0.08)' }}>
              <Building2 className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Enterprise customers</h3>
              <p className="text-sm text-slate-500">Manage customer onboarding, commercial agreements and application access.</p>
            </div>
          </div>
          <button onClick={loadAll} className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors" title="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Enterprise management" className="flex flex-wrap gap-2 border-b pb-4 mb-5">{([['overview','Overview'],['accounts','Customers'],['onboarding','Onboarding'],['invitations','Invitations'],['contracts','Contracts'],['licences','Licences'],['entitlements','Application access & usage'],['audit','Audit trail']] as const).map(([id,title])=><button key={id} disabled={busy!==null} aria-current={tab===id?'page':undefined} onClick={()=>setTab(id)} className={'rounded-lg px-3 py-2 text-sm font-medium '+(tab===id?'bg-violet-100 text-violet-900':'text-slate-600 hover:bg-slate-100')}>{title}</button>)}</nav>
        {actionError && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg mb-4 text-sm" style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.25)' }}>
            <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />
            <span className="text-red-700">{actionError}</span>
          </div>
        )}
        {savedKey === 'contract' && <p className="text-xs text-green-700 mb-3">Contract saved.</p>}
        {savedKey === 'licence' && <p className="text-xs text-green-700 mb-3">Licence provisioned — it is pending activation.</p>}
        {savedKey === 'org-provisioned' && <p className="text-xs text-green-700 mb-3">Organization provisioned. Invite one designated administrator to become its owner, then provision and activate its licence.</p>}
        {savedKey === 'org-email-sent' && <p role="status" className="text-sm text-green-700 mb-3">Invitation accepted by the email service. Inbox delivery is not yet confirmed.</p>}
        {savedKey === 'org-invited' && <p className="text-xs text-green-700 mb-3">Invitation created — valid for 7 days, single-use, bound to the invited email.</p>}

        {inviteInfo && (
          <div className="rounded-lg p-4 mb-5" style={{ background: 'rgba(22,163,74,0.05)', border: '1px solid rgba(22,163,74,0.3)' }}>
            <p className="text-xs font-bold uppercase tracking-wide text-green-800 mb-1">Invitation ready — share securely</p>
            <p className="text-xs text-slate-600 mb-2">
              Send this link to <span className="font-bold">{inviteInfo.email}</span>. It is single-use, bound to that email address,
              and expires in 7 days. It grants membership only — it does not activate any licence.
            </p>
            <code className="block text-xs bg-white border border-slate-200 rounded p-2 break-all">{'https://poddleme.com'}/#join-org/{inviteInfo.token}</code>
            <button
              onClick={() => { navigator.clipboard.writeText(`https://poddleme.com/#join-org/${inviteInfo.token}`).catch(() => setActionError("Could not copy invitation link.")); }}
              className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-green-600 hover:bg-green-700"
            >
              <Save className="w-3 h-3" /> Copy invitation link
            </button>
          </div>
        )}

        {tab==='invitations'&&<>
        <section className="rounded-lg border border-blue-200 bg-blue-50 p-4 mb-5 space-y-3">
          <PlatformInvitations />
          <h4 className="font-bold text-slate-900">Customer invitations</h4>
          <p className="text-sm text-slate-600">For a new organization, invite exactly one designated customer administrator first. They become the organization owner when they accept. Invite additional administrators and employees after onboarding. Send an invitation email as the primary action. If delivery fails, copy the secure link and share it directly.</p>
          {orgs.length === 0 ? <p className="text-sm text-slate-600">No organizations available. Provision a customer organization in Onboarding first.</p> : <>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-xs font-semibold">Organization<select className={inputCls} value={inviteForm?.organization_id ?? ''} onChange={e => setInviteForm(e.target.value ? { organization_id: e.target.value, email: '', role: 'admin' } : null)}><option value="">Select organization</option>{orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
              <label className="text-xs font-semibold">Recipient email<input className={inputCls} type="email" disabled={!inviteForm} value={inviteForm?.email ?? ''} onChange={e => setInviteForm(old => old ? {...old,email:e.target.value} : null)} placeholder="admin@company.com"/></label>
              <label className="text-xs font-semibold">Role<select className={inputCls} disabled={!inviteForm} value={inviteForm?.role ?? 'admin'} onChange={e => setInviteForm(old => old ? {...old,role:e.target.value as 'admin' | 'member'} : null)}><option value="admin">Administrator</option><option value="member">Member</option></select></label>
            </div>
            <button onClick={sendCustomerInvitation} disabled={busy !== null || !inviteForm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteForm.email.trim())} className="ml-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy === 'org-email' ? 'Sending…' : 'Send invitation email'}</button>
            <button onClick={inviteOrgAdmin} disabled={busy !== null || !inviteForm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteForm.email.trim())} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-50">{busy === 'org-invite' ? 'Creating…' : 'Create link only'}</button>
          </>}
        </section>

        <section className="mb-5 rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between mb-3"><h4 className="font-bold">Invitation history</h4><button onClick={refreshInvitations} className="text-sm text-blue-700">Refresh invitations</button></div>
          <p className="text-xs text-slate-500 mb-3">Latest 200 invitations. Acceptance is separate from email submission or copying a link.</p><label className="text-xs"><input type="checkbox" checked={showRevoked} onChange={event => setShowRevoked(event.target.checked)} /> Show revoked invitations</label>
          {historyError && <p className="text-sm text-red-700">{historyError}</p>}
          <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr><th>Organization</th><th>Recipient</th><th>Role</th><th>Invitation status</th><th>Email status</th><th>Created at</th><th>Expires at</th><th>Accepted at</th><th>Actions</th></tr></thead><tbody>
          {invitationHistory.filter(i => showRevoked || i.delivery_status !== "cancelled").map(i => <tr key={i.id} className="border-t border-slate-200"><td className="py-2">{orgName(i.organization_id)}</td><td>{i.invited_email}</td><td>{i.role}</td><td>{i.accepted_at ? 'Accepted' : i.delivery_status === 'cancelled' ? 'Revoked' : new Date(i.expires_at).getTime() <= Date.now() ? 'Expired' : 'Pending acceptance'}</td><td>{i.delivery_status === 'sent' ? 'Submitted to provider' : i.delivery_status === 'pending' ? 'Not sent / manual link' : i.delivery_status}</td><td>{formatInviteTime(i.created_at)}</td><td>{formatInviteTime(i.expires_at)}</td><td>{formatInviteTime(i.accepted_at)}</td><td>{!i.accepted_at && i.delivery_status !== "cancelled" && <button disabled={revoking !== null} onClick={() => revokeInvitation(i.id)} className="text-red-700 text-xs font-semibold disabled:opacity-50">{revoking === i.id ? "Revoking…" : "Revoke"}</button>}</td></tr>)}
          </tbody></table></div>
          {!historyError && invitationHistory.length === 0 && <p className="text-sm text-slate-500">No invitations loaded.</p>}
        </section>

        </>}
        {/* Convert enquiries */}
        {convertibleEnquiries.length > 0 && tab === 'onboarding' && (
          <div className="rounded-lg p-4 mb-5" style={{ background: 'rgba(22,163,74,0.04)', border: '1px solid rgba(22,163,74,0.25)' }}>
            <p className="text-xs font-bold uppercase tracking-wide text-green-800 mb-2">Convert qualified enquiries into accounts</p>
            <div className="space-y-2">
              {convertibleEnquiries.map(e => (
                <div key={e.id} className="flex items-center justify-between gap-3 flex-wrap text-sm">
                  <span className="text-slate-700">{e.company_name} · {e.full_name} · <span className="capitalize text-slate-500">{e.status.replace('_', ' ')}</span></span>
                  <button onClick={() => createAccountFromEnquiry(e.id)} disabled={busy === `enquiry:${e.id}`} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-green-600 hover:bg-green-700 disabled:opacity-50">
                    {busy === `enquiry:${e.id}` ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" /> : <Plus className="w-3 h-3" />}
                    Create account
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Provision organization (invitation-based onboarding) */}
        {tab === 'onboarding' && (
          <div className="rounded-lg p-4 mb-5" style={{ background: 'rgba(37,99,235,0.04)', border: '1px solid rgba(37,99,235,0.2)' }}>
            <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Provision a customer organization</p>
              {!orgForm && (
                <button onClick={() => setOrgForm({ name: '', account_id: '', admin_email: '' })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700">
                  <Building2 className="w-3 h-3" /> New organization
                </button>
              )}
            </div>
            {orgForm && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500">Creates the organization, links it to an approved enterprise account, and optionally creates the first email-bound admin invitation. The first designated administrator becomes its owner on acceptance. The invitation does not activate a licence — activate one explicitly from the account after onboarding.</p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Organization name</label>
                    <input value={orgForm.name} onChange={e => setOrgForm({ ...orgForm, name: e.target.value })} placeholder="e.g. Acme Corporation" className={inputCls} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Enterprise account</label>
                    <select value={orgForm.account_id} onChange={e => setOrgForm({ ...orgForm, account_id: e.target.value })} className={inputCls}>
                      <option value="">Not linked yet</option>
                      {accounts.map(a => <option key={a.id} value={a.id}>{a.legal_company_name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">First admin email (optional)</label>
                    <input type="email" value={orgForm.admin_email} onChange={e => setOrgForm({ ...orgForm, admin_email: e.target.value })} placeholder="admin@acme.com" className={inputCls} />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={provisionOrganization} disabled={busy === 'org-provision' || !orgForm.name.trim()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
                    {busy === 'org-provision' ? <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" /> : <Building2 className="w-3.5 h-3.5" />}
                    Provision organization
                  </button>
                  <button onClick={() => setOrgForm(null)} className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 border border-slate-300 hover:bg-slate-50">
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600 text-center py-8">{loadError}</p>
        ) : tab === 'overview' ? (
          <div className="space-y-5"><div className="grid gap-3 sm:grid-cols-3">{[['Customers',accounts.length],['Active contracts',contracts.filter(c=>c.status==='active').length],['Active licences',licences.filter(l=>l.status==='active').length]].map(([title,count])=><div key={title} className="rounded-xl border p-4"><p className="text-sm text-slate-500">{title}</p><strong className="text-2xl">{count}</strong></div>)}</div><h3 className="font-semibold">Customer onboarding journey</h3><div className="grid gap-3 sm:grid-cols-2">{([['onboarding','1. Create customer and organization','Convert a qualified enquiry and link a customer organization.'],['accounts','2. Review customer and contract','Open the customer record and create or update its contract.'],['licences','3. Manage application licence','Provision and explicitly activate approved access.'],['invitations','4. Invite customer users','Send email invitations and monitor acceptance.']] as const).map(([id,title,description])=><button key={id} onClick={()=>setTab(id)} className="rounded-xl border p-4 text-left hover:border-violet-500"><strong>{title}</strong><p className="text-sm text-slate-600 mt-1">{description}</p></button>)}</div><p className="text-sm text-slate-600">API access is configured separately under Enterprise API in the main navigation.</p></div>
        ) : tab === 'onboarding' || tab === 'invitations' ? null : tab === 'accounts' ? (
          accounts.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No enterprise accounts yet. Add a company in Enterprise API or convert a qualified enquiry in Onboarding.</p>
          ) : (
            <div className="space-y-3"><label className="block text-sm">Find a customer<input className={inputCls} value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)} placeholder="Company name or contact email"/></label>{accounts.filter(a=>(a.legal_company_name+' '+(a.primary_contact_email??'')).toLowerCase().includes(customerSearch.toLowerCase())).map(renderAccount)}</div>
          )
        ) : tab === 'contracts' ? (
          contracts.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No contracts yet. Open a customer to create one.</p>
          ) : (
            <div className="space-y-2">
              {contracts.map(c => {
                const acc = accounts.find(a => a.id === c.account_id);
                return (
                  <div key={c.id} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-bold text-slate-900">{acc?.legal_company_name ?? 'Unknown account'} — {formatMoney(c.contract_value, c.currency)}</p>
                    <p className="text-xs text-slate-500">{c.start_date ?? '—'} → {c.end_date ?? '—'} · {label(CONTRACT_STATUSES, c.status)}</p><button className="mt-2 text-sm text-violet-700" onClick={()=>{setCustomerSearch('');setExpandedId(c.account_id);setAccountSection('contracts');setTab('accounts');}}>Manage contract</button>
                  </div>
                );
              })}
            </div>
          )
        ) : tab === 'licences' ? (
          licences.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No licences yet.</p>
          ) : (
            <div className="space-y-2">
              {licences.map(l => {
                const acc = accounts.find(a => a.id === l.account_id);
                const style = LICENCE_STATUS_STYLES[l.status];
                return (
                  <div key={l.id} className="rounded-lg border border-slate-200 p-3 flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {acc?.legal_company_name ?? 'Unknown account'} — {label(LICENCE_TYPES, l.licence_type)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {LICENCE_STATUS_LABELS[l.status]} · {l.authorized_users ?? '—'} users · access {l.access_start ?? '—'} → {l.access_end ?? 'no end'}
                      </p>
                    </div>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ color: style.color, background: style.bg }}>
                      {LICENCE_STATUS_LABELS[l.status]}
                    </span><button className="text-sm text-violet-700" onClick={()=>{setCustomerSearch('');setExpandedId(l.account_id);setAccountSection('licences');setTab('accounts');}}>Manage licence</button>
                  </div>
                );
              })}
            </div>
          )
        ) : tab === 'entitlements' ? (
          <>
          {entitlements.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No licensed organizations yet. Provision and activate a licence to see entitlements here.</p>
          ) : (
            <div className="space-y-3">
              {entitlements.map(row => {
                const ent = row.ex_entitlement ?? {};
                const status = ent.status ?? 'none';
                const style = ENTITLEMENT_STATUS_LABELS[status] ?? ENTITLEMENT_STATUS_LABELS.none;
                const usage = ent.usage ?? {};
                const violations = ent.violations ?? [];
                const limits: Array<[string, number | null | undefined, number | undefined]> = [
                  ['authorized_users', ent.authorized_users, (usage.current_users ?? 0) + (usage.reserved_seats ?? 0)],
                  ['max_workspaces', ent.max_workspaces, usage.current_workspaces],
                  ['max_departments', ent.max_departments, undefined],
                  ['ai_session_limit', ent.ai_session_limit, usage.ai_sessions_used],
                ];
                return (
                  <div key={row.ex_organization_id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-900">{row.ex_organization_name ?? 'Unknown organization'}</span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ color: style.color, background: style.bg }}>
                            {style.label}
                          </span>
                          {ent.in_grace && status === 'grace' && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full text-amber-700" style={{ background: 'rgba(245,158,11,0.12)' }}>
                              {ent.grace_period_days ?? 0} day grace
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Account: {row.ex_account_name ?? '—'} · Source: {ent.licence_type ? label(LICENCE_TYPES, ent.licence_type) : 'no active licence'} · Support: {ent.support_level ? label(SUPPORT_LEVELS, ent.support_level) : '—'}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Access: {ent.access_start ?? '—'} → {ent.access_end ?? 'no end'} · Usage period: {usage.period_start ?? '—'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                      {limits.map(([key, limit, used]) => {
                        const pct = usagePercent(used, limit);
                        const over = pct !== null && pct >= 100;
                        return (
                          <div key={key} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{USAGE_LIMIT_LABELS[key]}</p>
                            {limit === null || limit === undefined ? (
                              <p className="text-sm font-bold text-slate-700 mt-0.5">{used !== undefined ? `${used} used` : '—'} <span className="text-xs font-normal text-slate-400">· no limit</span></p>
                            ) : (
                              <>
                                <p className={`text-sm font-bold mt-0.5 ${over ? 'text-red-600' : 'text-slate-700'}`}>
                                  {used ?? 0} / {limit}
                                </p>
                                <div className="w-full h-1.5 rounded-full bg-slate-200 mt-1.5 overflow-hidden">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${Math.min(pct ?? 0, 100)}%`,
                                      background: over ? '#dc2626' : (pct ?? 0) >= 70 ? '#d97706' : '#16a34a',
                                    }}
                                  />
                                </div>
                                <p className={`text-[11px] mt-1 font-semibold ${over ? 'text-red-600' : 'text-slate-400'}`}>
                                  {pct ?? 0}% used{over ? ' · over limit' : ''}
                                </p>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {usage.reserved_seats ? (
                      <p className="text-xs text-slate-500 mt-2">{usage.reserved_seats} seat{usage.reserved_seats === 1 ? '' : 's'} reserved by pending invitations (included in the licensed-user count).</p>
                    ) : null}

                    {ent.capabilities && ent.capabilities.length > 0 && (
                      <p className="text-xs text-slate-500 mt-2">Licensed capabilities: <span className="font-semibold text-slate-600">{ent.capabilities.map(c => String(c).replace(/_/g, ' ')).join(', ')}</span></p>
                    )}

                    {violations.length > 0 && (
                      <div className="mt-3 rounded-lg p-3" style={{ background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.25)' }}>
                        <p className="text-xs font-bold uppercase tracking-wide text-red-700 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" /> Contractual limits exceeded
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {violations.map((v, i) => (
                            <li key={i} className="text-xs text-red-700">
                              {USAGE_LIMIT_LABELS[v.limit ?? ''] ?? v.limit}: {v.used ?? '—'} in use against a limit of {v.limit_value ?? '—'}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
              <p className="text-xs text-slate-400">Licence changes are made on the Licences tab and are recorded in the commercial audit trail.</p>
            </div>
          )}
          {renderAiConsumption()}
          </>
        ) : (
          audit.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No commercial activity recorded yet.</p>
          ) : (
            <div className="space-y-1.5">
              {audit.map(a => (
                <div key={a.id} className="flex items-center gap-3 text-xs py-1.5 border-b border-slate-50">
                  <span className="text-slate-400 w-36 flex-shrink-0">{new Date(a.created_at).toLocaleString()}</span>
                  <span className="font-bold text-slate-700">{AUDIT_ACTIONS[a.action] ?? a.action}</span>
                  <span className="text-slate-500">{ownerEmail(a.admin_id)}</span>
                  {a.details?.new_status ? <span className="text-slate-400">→ {String(a.details.new_status).replace('_', ' ')}</span> : null}
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'accounts' && accounts.length > 0 && <p className="text-xs text-slate-400 mt-4">{accounts.length} account{accounts.length === 1 ? '' : 's'} · {contracts.length} contract{contracts.length === 1 ? '' : 's'} · {licences.length} licence{licences.length === 1 ? '' : 's'}</p>}
      </div>
    </div>
  );
}
