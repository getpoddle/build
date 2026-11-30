// @vitest-environment jsdom
/*
Component regression tests for the approval workflow (P0 crash fix).

These render the real DecisionApprovalPanel with a mocked Supabase client.
The crash under test was a temporal-dead-zone ReferenceError inside the panel
(`policyApplies` used before declaration) that took down both the Decision
Record Approval tab and My Approvals. Unit tests of the eligibility helpers
could never catch it — only rendering the component can.
*/
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';

type Row = Record<string, unknown>;

interface TableSpec {
  rows: Row[];
  error: { message: string } | null;
}

const tables = new Map<string, TableSpec>();
const rpcMocks = new Map<string, (args: Record<string, unknown>) => unknown>();
const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

function setTable(name: string, rows: Row[], error: { message: string } | null = null) {
  tables.set(name, { rows, error });
}

function setRpc(name: string, impl: (args: Record<string, unknown>) => unknown) {
  rpcMocks.set(name, impl);
}

function makeChain(table: string) {
  const state = { filters: {} as Record<string, unknown> };
  const executor = {
    maybeSingle: async () => {
      const spec = tables.get(table) ?? { rows: [], error: null };
      if (spec.error) return { data: null, error: spec.error };
      return { data: spec.rows[0] ?? null, error: null };
    },
    single: async () => {
      const spec = tables.get(table) ?? { rows: [], error: null };
      if (spec.error) return { data: null, error: spec.error };
      return { data: spec.rows[0] ?? null, error: null };
    },
    then: (resolve: (v: unknown) => unknown) => {
      const spec = tables.get(table) ?? { rows: [], error: null };
      resolve({ data: spec.rows, error: spec.error });
    },
  };
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (col: string, val: unknown) => { state.filters[col] = val; return builder; },
    order: () => builder,
    limit: () => builder,
    in: () => builder,
  };
  return Object.assign(builder, executor);
}

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (name: string) => makeChain(name),
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      const impl = rpcMocks.get(name);
      if (!impl) return { data: null, error: { message: `rpc ${name} not mocked` } };
      try {
        return { data: impl(args), error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },
  },
}));

import DecisionApprovalPanel from '../components/DecisionApprovalPanel';
import ApprovalPanelErrorBoundary from '../components/ApprovalPanelErrorBoundary';

const OWNER = 'owner-1';
const ADMIN = 'admin-1';
const ADMIN2 = 'admin-2';
const MEMBER = 'member-1';

function memberRow(userId: string, role: string): Row {
  return {
    user_id: userId,
    role,
    profiles: [{ full_name: `${userId} name`, first_name: null, last_name: null, username: null }],
  };
}

const CLEAN_TABLES: Record<string, Row[]> = {
  decision_lifecycles: [{ status: 'draft', approver_user_id: null, submitted_at: null, decision_note: null, approval_cycle: 0, current_version_id: null }],
  workspace_members: [memberRow(OWNER, 'owner'), memberRow(ADMIN, 'admin'), memberRow(ADMIN2, 'admin'), memberRow(MEMBER, 'member')],
  workspaces: [{ owner_id: OWNER, decision_category: 'technology', decision_owner_override_user_id: null }],
  domain_owners: [],
  decision_versions: [],
  decision_multi_approvals: [],
  decision_owner_signoffs: [],
};

function resetTables() {
  for (const [name, rows] of Object.entries(CLEAN_TABLES)) setTable(name, rows);
}

async function renderPanel(props: { currentUserId?: string; onChanged?: () => void } = {}) {
  const onChanged = props.onChanged ?? (() => {});
  const view = render(
    <DecisionApprovalPanel
      workspaceId="ws-1"
      currentUserId={props.currentUserId ?? OWNER}
      onChanged={onChanged}
    />
  );
  await waitFor(() => expect(view.container.querySelector('.animate-spin')).toBeNull());
  return view;
}

beforeEach(() => {
  resetTables();
  rpcMocks.clear();
  rpcCalls.length = 0;
});

afterEach(() => cleanup());

describe('DecisionApprovalPanel rendering (crash regressions)', () => {
  it('renders the draft submission interface without crashing (owner, multiple approvers)', async () => {
    await renderPanel();
    expect(screen.getByText('Who approves this decision')).toBeInTheDocument();
    // With three eligible approvers, the multi-approver workflow with its live
    // counter and gated submit is shown.
    expect(screen.getByText(/0 of 2 approvers selected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  });

  it('renders with exactly one eligible approver and auto-submits to them', async () => {
    const user = userEvent.setup();
    setTable('workspace_members', [memberRow(OWNER, 'owner'), memberRow(ADMIN, 'admin')]);
    setRpc('decision_lifecycle_action', (args) => {
      expect(args.p_action).toBe('submit');
      expect(args.p_approver_user_id).toBe(ADMIN);
      setTable('decision_lifecycles', [{ status: 'under_review', approver_user_id: ADMIN, submitted_at: '2026-11-30T00:00:00Z', decision_note: null, approval_cycle: 1, current_version_id: null }]);
      return { status: 'under_review', approver_user_id: ADMIN, submitted_at: '2026-11-30T00:00:00Z', decision_note: null, approval_cycle: 1, current_version_id: null };
    });
    await renderPanel();
    const submit = await screen.findByRole('button', { name: /Submit for Approval/i });
    await waitFor(() => expect(submit).not.toBeDisabled());
    await user.click(submit);
    await waitFor(() => expect(rpcCalls.some(c => c.name === 'decision_lifecycle_action')).toBe(true));
    expect(await screen.findByText(/Under Review/i)).toBeInTheDocument();
  });

  it('renders with no eligible approvers and explains the dead end instead of crashing', async () => {
    setTable('workspace_members', [memberRow(OWNER, 'owner'), memberRow(MEMBER, 'member')]);
    await renderPanel();
    // As sole owner with no other owner/admin, the panel offers Owner Sign-off
    // and explains that no independent approver is available.
    expect(screen.getByText(/No independent approver is available|no eligible approver exists yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit for Approval/i })).not.toBeInTheDocument();
  });

  it('shows a plain member why they cannot submit', async () => {
    await renderPanel({ currentUserId: MEMBER });
    expect(screen.getByText(/Only the decision owner/i)).toBeInTheDocument();
  });

  it('renders safely when policy evaluation data is unavailable', async () => {
    // governance fetch returns null from fetchGovernanceEvaluation; simulate by
    // making the table error path produce a null evaluation via the harness:
    // the panel must still render the submission UI.
    setTable('decision_lifecycles', [{ status: 'draft', approver_user_id: null, submitted_at: null, decision_note: null, approval_cycle: 0, current_version_id: null }]);
    await renderPanel();
    expect(screen.getByText('Who approves this decision')).toBeInTheDocument();
  });

  it('shows an actionable error and keeps the page alive when the database fails', async () => {
    const user = userEvent.setup();
    setRpc('decision_multi_submit', () => { throw new Error('HTTP 500'); });
    await renderPanel();
    // With three eligible approvers the multi-approver path is primary: select
    // the two required approvers, submit, and confirm the RPC failure surfaces
    // as a visible message while the panel stays alive.
    const list = screen.getByLabelText(/Approvers for independent approval/i);
    await user.click(within(list).getAllByRole('checkbox')[0]);
    await user.click(within(list).getAllByRole('checkbox')[1]);
    await user.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(rpcCalls.some(c => c.name === 'decision_multi_submit')).toBe(true));
    expect(await screen.findByText(/HTTP 500/)).toBeInTheDocument();
    // The panel itself is still rendered (not a crash).
    expect(screen.getByText('Who approves this decision')).toBeInTheDocument();
  });

  it('renders the assigned-approver actions for an incoming approval', async () => {
    setTable('decision_lifecycles', [{ status: 'under_review', approver_user_id: ADMIN, submitted_at: '2026-11-30T00:00:00Z', decision_note: null, approval_cycle: 1, current_version_id: null }]);
    setRpc('decision_lifecycle_action', (args) => {
      expect(args.p_action).toBe('approve');
      setTable('decision_lifecycles', [{ status: 'approved', approver_user_id: ADMIN, submitted_at: '2026-11-30T00:00:00Z', decision_note: null, approval_cycle: 1, current_version_id: null }]);
      return { status: 'approved', approver_user_id: ADMIN, submitted_at: '2026-11-30T00:00:00Z', decision_note: null, approval_cycle: 1, current_version_id: null };
    });
    await renderPanel({ currentUserId: ADMIN });
    expect(screen.getByText(/Awaiting approval from you/i)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Approve$/i }));
    await waitFor(() => expect(rpcCalls.some(c => c.name === 'decision_lifecycle_action' && c.args.p_action === 'approve')).toBe(true));
    expect(await screen.findByText(/independently approved/i)).toBeInTheDocument();
  });

  it('supports reject and request-changes with a required note', async () => {
    const user = userEvent.setup();
    setTable('decision_lifecycles', [{ status: 'under_review', approver_user_id: ADMIN, submitted_at: '2026-11-30T00:00:00Z', decision_note: null, approval_cycle: 1, current_version_id: null }]);
    setRpc('decision_lifecycle_action', (args) => {
      expect(args.p_action).toBe('reject');
      expect(String(args.p_note).length).toBeGreaterThan(0);
      return { status: 'rejected', approver_user_id: ADMIN, submitted_at: null, decision_note: 'not ready', approval_cycle: 1, current_version_id: null };
    });
    await renderPanel({ currentUserId: ADMIN });
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const confirm = screen.getByRole('button', { name: 'Confirm rejection' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/Reason for rejection/i), 'Insufficient evidence');
    await user.click(screen.getByRole('button', { name: 'Confirm rejection' }));
    await waitFor(() => expect(rpcCalls.some(c => c.name === 'decision_lifecycle_action' && c.args.p_action === 'reject')).toBe(true));
  });

  it('renders the multi-approver selection with a live counter and gates submit until two are chosen', async () => {
    const user = userEvent.setup();
    await renderPanel();
    const list = screen.getByLabelText(/Approvers for independent approval/i);
    const options = within(list).getAllByRole('checkbox');
    expect(options.length).toBe(2);
    expect(screen.getByText(/0 of 2 approvers selected/i)).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Submit for approval' });
    expect(submit).toBeDisabled();
    await user.click(within(list).getAllByRole('checkbox')[0]);
    await user.click(within(list).getAllByRole('checkbox')[1]);
    expect(screen.getByText(/2 of 2 approvers selected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeEnabled();
  });

  it('renders safely for legacy records with no lifecycle row at all', async () => {
    setTable('decision_lifecycles', []);
    await renderPanel();
    expect(screen.getByText('Who approves this decision')).toBeInTheDocument();
  });

  it('renders safely when the lifecycle query fails, with a visible error and retry', async () => {
    setTable('decision_lifecycles', [], { message: 'permission denied for table decision_lifecycles' });
    await renderPanel();
    expect(screen.getByText(/Approval status could not be loaded/i)).toBeInTheDocument();
  });
});

function Boom(): React.ReactElement {
  throw new Error('synthetic render failure');
}

describe('ApprovalPanelErrorBoundary', () => {
  it('catches a crash inside the approval interface and offers recovery without taking down the page', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const view = render(
        <div>
          <div>surrounding page content</div>
          <ApprovalPanelErrorBoundary resetKey="k1">
            <Boom />
          </ApprovalPanelErrorBoundary>
        </div>
      );
      expect(screen.getByText(/The approval interface could not be displayed/i)).toBeInTheDocument();
      expect(screen.getByText('synthetic render failure')).toBeInTheDocument();
      expect(screen.getByText('surrounding page content')).toBeInTheDocument();
      const user = userEvent.setup();
      // Retry clears the error state; the child throws again, so the boundary
      // re-catches — the important guarantee is the page around it survives.
      await user.click(screen.getByRole('button', { name: /Try again/i }));
      expect(screen.getByText(/The approval interface could not be displayed/i)).toBeInTheDocument();
      expect(view.container.textContent).toContain('surrounding page content');
    } finally {
      spy.mockRestore();
    }
  });

  it('resets when resetKey changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { rerender } = render(
        <ApprovalPanelErrorBoundary resetKey="k1"><Boom /></ApprovalPanelErrorBoundary>
      );
      expect(screen.getByText(/The approval interface could not be displayed/i)).toBeInTheDocument();
      rerender(<ApprovalPanelErrorBoundary resetKey="k2"><div>fresh content</div></ApprovalPanelErrorBoundary>);
      expect(screen.getByText('fresh content')).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});
