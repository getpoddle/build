import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import AgentActionReviews from '../components/AgentActionReviews';

type Organization = { id: string; name: string };
type Agent = { agent_id: string; agent_name: string; action_code: string; category: string; max_amount_minor: number; currency: string; authority_reference: string; expires_at: string; revoked_at: string | null };
const muted = { color: 'var(--app-text-secondary)' };
const surface = { background: 'var(--app-surface)', borderColor: 'var(--app-border)', color: 'var(--app-text-primary)' };

export default function AgentWorkforcePage() {
  const { user } = useAuth();
  const [selected, setSelected] = useState('');
  const orgs = useQuery({
    queryKey: ['user', user?.id, 'agent-workforce-organizations'],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from('organization_members')
        .select('organization_id, organizations(name)').eq('user_id', user!.id).in('role', ['owner', 'admin']);
      if (error) throw error;
      return (data ?? []).map((r: { organization_id: string; organizations: { name: string } | { name: string }[] | null }) => ({
        id: r.organization_id, name: (Array.isArray(r.organizations) ? r.organizations[0]?.name : r.organizations?.name) ?? r.organization_id,
      })) as Organization[];
    },
  });
  const organizations = orgs.isError ? [] : orgs.data ?? [];
  const organizationId = organizations.some(o => o.id === selected) ? selected : organizations[0]?.id;
  return <main className="p-4 sm:p-8 max-w-6xl mx-auto space-y-5">
    <header><h1 className="text-2xl font-semibold">Agent Workforce</h1><p className="text-sm mt-1" style={muted}>Supervise your organization's AI agents and their delegated authority.</p></header>
    {orgs.isPending && user ? <p role="status">Loading organizations…</p> : orgs.isError ? <p role="alert">Could not load organizations. <button className="underline" onClick={() => void orgs.refetch()}>Retry</button></p> : !organizationId ? <section className="panel p-5"><p>Agent Workforce is available to organization owners and administrators.</p></section> : <>
      <label className="block text-sm max-w-md">Organization<select className="block w-full mt-1 border rounded-lg p-2" style={surface} value={organizationId} onChange={e => setSelected(e.target.value)}>{organizations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <AgentRegistry key={user!.id + ':' + organizationId} userId={user!.id} organizationId={organizationId} />
      <AgentActionReviews key={user!.id + ':review:' + organizationId} userId={user!.id} organizationId={organizationId} />
    </>}
  </main>;
}

function AgentRegistry({ userId, organizationId }: { userId: string; organizationId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const registry = useQuery({
    queryKey: ['user', userId, 'agent-workforce', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('enterprise_api_organization_agent_grants', { p_organization: organizationId });
      if (error || !Array.isArray(data)) throw new Error('Registry unavailable');
      return data as Agent[];
    },
    staleTime: 0,
    gcTime: 0,
  });
  async function revoke(agent: Agent) {
    if (busy || registry.isError || !window.confirm('Permanently revoke this agent credential? Future API requests using it will be rejected.')) return;
    setBusy(true); setMessage(''); setFailed(false);
    try {
      const { data, error } = await supabase.rpc('enterprise_api_organization_revoke_agent', { p_organization: organizationId, p_agent: agent.agent_id });
      if (error || data !== true) throw new Error('Revocation not confirmed');
      setMessage('Agent credential revoked.');
    } catch { setFailed(true); setMessage('Revocation could not be confirmed. Refresh and retry if needed.'); }
    finally { await registry.refetch(); setBusy(false); }
  }
  const agents = registry.isError ? [] : registry.data ?? [];
  return <section className="space-y-4">
    <div className="panel p-4 flex flex-wrap gap-3 justify-between items-center">
      <div><h2 className="font-semibold">Registered agents</h2><p className="text-sm" style={muted}>Credentials are issued by your Poddle account representative. Agents can request review but cannot receive execution approval through this layer.</p><a className="text-sm underline" href="/developers/">API documentation</a></div>
      <button className="btn-secondary" disabled={busy || registry.isFetching} onClick={() => void registry.refetch()}><RefreshCw className="w-4 h-4 inline mr-1" />Refresh</button>
    </div>
    {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
    {registry.isError ? <div className="panel p-4" role="alert">Agent registry is unavailable. Verify your enterprise access or try again.</div> : registry.isPending || registry.isFetching ? <p role="status">Loading agent registry…</p> : agents.length === 0 ? <div className="panel p-5">No agents registered for this organization. Contact your Poddle account representative to register an agent.</div> : <>
      <p className="text-xs" style={muted}>Showing {agents.length}{agents.length === 500 ? ' (latest 500)' : ''} registered grants. Credential status does not establish operational health or authorization.</p>
      <div className="grid gap-3 sm:grid-cols-2">{agents.map(agent => {
        const expires = Date.parse(agent.expires_at);
        const status = agent.revoked_at ? 'Revoked' : !Number.isFinite(expires) ? 'Status unavailable' : expires <= Date.now() ? 'Expired' : 'Not revoked · Review only';
        return <article className="panel p-4 space-y-3 min-w-0" key={agent.agent_id} aria-label={agent.agent_name}>
          <div className="flex flex-wrap gap-2 justify-between"><h3 className="font-semibold break-all">{agent.agent_name}</h3><span className="text-xs font-medium">{status}</span></div>
          <dl className="grid grid-cols-2 gap-3 text-sm break-words">
            <div><dt style={muted}>Action</dt><dd className="break-all">{agent.action_code}</dd></div>
            <div><dt style={muted}>Category</dt><dd>{agent.category}</dd></div>
            <div><dt style={muted}>Limit (minor units)</dt><dd>{agent.max_amount_minor.toLocaleString()} {agent.currency}</dd></div>
            <div><dt style={muted}>Expires</dt><dd>{Number.isFinite(expires) ? new Date(expires).toLocaleDateString() : 'Unavailable'}</dd></div>
            <div className="col-span-2"><dt style={muted}>Delegation reference</dt><dd className="break-all">{agent.authority_reference}</dd></div>
            <div className="col-span-2"><dt style={muted}>Agent ID</dt><dd className="break-all">{agent.agent_id}</dd></div>
          </dl>
          <button className="btn-secondary text-red-600" disabled={busy || !!agent.revoked_at} onClick={() => void revoke(agent)}>Revoke credential</button>
        </article>;
      })}</div>
    </>}
  </section>;
}
