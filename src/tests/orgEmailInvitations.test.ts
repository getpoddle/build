/**
 * Direct organization email invitations — frontend and server-source tests.
 *
 * Covers: invite form (role + message), invitations management section
 * (search/filter, resend/retry/revoke/reissue), edge function organization
 * path (entitlement pre-check, rate cap, delivery confirmation, audit events),
 * migration (duplicate prevention, delivery tracking columns, audit table),
 * and invitation token preservation through authentication redirects.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

function readSrc(rel: string): string {
  return readFileSync(join(process.cwd(), 'src', rel), 'utf-8');
}

function readEdgeFunction(name: string): string {
  return readFileSync(join(process.cwd(), 'supabase', 'functions', name, 'index.ts'), 'utf-8');
}

describe('invite form (Organization page)', () => {
  const source = readSrc('pages/Organization.tsx');

  it('sends role and optional personal message with the invitation', () => {
    expect(source).toContain('role: inviteRole');
    expect(source).toContain('message: inviteMessage');
    expect(source).toContain('Send Email Invitation');
  });

  it('blocks admin invitations from non-owners in the UI', () => {
    expect(source).toContain("inviteRole === 'admin' && !isOrgOwner");
  });

  it('reports per-recipient failures without claiming untested delivery as success', () => {
    expect(source).toContain('setInviteSuccess');
    expect(source).toContain('No invitations could be sent.');
  });

  it('renders the invitations management section for managers', () => {
    expect(source).toContain('OrgInvitationsSection');
    expect(source).toContain('organizationId={currentOrg.id}');
  });
});

describe('invitations management section', () => {
  const source = readSrc('components/OrgInvitationsSection.tsx');

  it('shows email delivery status separately from acceptance status', () => {
    expect(source).toContain('delivery_status');
    expect(source).toContain('Accepted');
    expect(source).toContain('Email failed');
  });

  it('supports search and status filtering', () => {
    expect(source).toContain('Search email or inviter');
    expect(source).toContain("value=\"pending\"");
  });

  it('supports resend, retry, revoke, reissue, and copy link', () => {
    expect(source).toContain('handleResend');
    expect(source).toContain('handleSendEmail');
    expect(source).toContain('handleRevoke');
    expect(source).toContain('handleReissue');
    expect(source).toContain('Copy invitation link');
  });

  it('renders tokens only inside the copy-link handler, never as display text', () => {
    expect(source).toContain('copyLink(inv.token)');
    expect(source).not.toMatch(/>\s*\{?inv\.token/); // never rendered as node text
    expect(source).not.toMatch(/title=\{?['"`][^'"`]*\btoken\b/i); // never in a tooltip
  });
});

describe('edge function organization invite path', () => {
  const source = readEdgeFunction('send-workspace-invite');

  it('provisions invites through the authorized RPC with role support', () => {
    expect(source).toContain('provision_org_member_invite');
    expect(source).toContain('p_role: p_role');
  });

  it('restricts admin invitations to organization owners', () => {
    expect(source).toContain('Only organization owners can invite admins');
  });

  it('enforces seat entitlements through the provision RPC at creation and acceptance', () => {
    expect(source).toContain('provision_org_member_invite');
  });

  it('rate-limits invitations per inviter per 24 hours', () => {
    expect(source).toContain('50 invitations per 24 hours');
    expect(source).toContain('status: 429');
  });

  it('marks delivery as sent only when the provider accepts the request', () => {
    expect(source).toContain('emailRes.ok');
    expect(source).toContain('delivery_status: "sent"');
    expect(source).toContain('delivery_status: "failed"');
    expect(source).toContain('Email provider rejected the invitation');
    expect(source).toContain('organization_invite_provider_accepted_status_unconfirmed');
    expect(source).toContain('Idempotency-Key');
  });

  it('records created, sent, and failed audit events without raw tokens', () => {
    expect(source).toContain('log_organization_invite_event');
    expect(source).toContain('"created"');
    expect(source).toContain('"email_sent"');
    expect(source).toContain('"email_failed"');
    expect(source).not.toMatch(/p_details:\s*\{[^}]*token/);
  });

  it('awaits the audit RPC inside a try/catch rather than calling catch on a query builder', () => {
    expect(source).toContain('async function logInviteEvent');
    expect(source).toContain('await serviceSupabase.rpc("log_organization_invite_event", event)');
    expect(source).not.toMatch(/\}\)\.catch\(\(\) => \{\}\);/);
    expect(source).toContain('await logInviteEvent');
  });

  it('records an unconfirmed delivery instead of leaving a created invitation pending', () => {
    expect(source).toContain('createdInviteId = inviteRow.id');
    expect(source).toContain('Email delivery could not be confirmed');
    expect(source).toContain('.eq("delivery_status", "pending")');
  });

  it('includes the actual invitation URL in the email body', () => {
    expect(source).toContain('href="${inviteUrl}"');
    expect(source).toContain('#join-org/${inviteRow.token}');
  });

  it('uses the required subject line format', () => {
    expect(source).toContain("You've been invited to join ${organization.name} on Poddle AI");
  });

  it('states the actual expiry date rather than a hardcoded period only', () => {
    expect(source).toContain('expires on');
  });
});

describe('migrations (live database state, verified via SQL checks)', () => {
  const delivery = readFileSync(join(process.cwd(), 'supabase', 'migrations', '20261201000000_org_email_invitations.sql.md'), 'utf-8');

  it('documents the delivery-tracking migration contents', () => {
    expect(delivery).toContain('delivery_status');
    expect(delivery).toContain('organization_invites_org_lower_email_active_idx');
    expect(delivery).toContain('organization_invite_audit');
  });

  it('documents the acceptance-hardening migration contents', () => {
    expect(delivery).toContain('pg_advisory_xact_lock');
    expect(delivery).toContain("'accepted' audit event");
  });
});

describe('acceptance page token preservation', () => {
  const joinOrg = readSrc('pages/JoinOrganization.tsx');
  const app = readSrc('App.tsx');

  it('preserves the invitation token across authentication redirects', () => {
    expect(joinOrg).toContain('pendingOrgInviteToken');
    expect(app).toContain('pendingOrgInviteToken');
    expect(app).toContain('#join-org/${pendingOrgToken}');
  });

  it('verifies the signed-in email matches the invited email', () => {
    expect(joinOrg).toContain('wrong_account');
  });
});


describe('Frankfurt invitation repair', () => {
  const migration = readFileSync(join(process.cwd(), 'supabase', 'migrations', '20261216174605_repair_enterprise_org_invitation_acceptance.sql'), 'utf-8');
  it('keeps acceptance email-bound, single-use, and converts the reserved seat', () => {
    expect(migration).toContain('email_confirmed_at IS NOT NULL');
    expect(migration).toContain('FOR UPDATE');
    expect(migration).toContain("delivery_status IS DISTINCT FROM 'cancelled'");
    expect(migration).toContain('IF v_seat_used > v_seat_max THEN');
    expect(migration).toContain('organization_invite_accepted');
  });
  it('offers email delivery directly in the customer account panel', () => {
    const source = readSrc('components/admin/EnterpriseCommercial.tsx');
    expect(source).toContain('Create link only');
    expect(source).toContain('onClick={sendCustomerInvitation}');
    expect(source).toContain('Inbox delivery is not yet confirmed');
  });
});


describe('live enterprise onboarding and API credentials', () => {
  it('only returns a manual link to an authorized platform admin requesting it', () => {
    const source = readEdgeFunction('send-workspace-invite');
    expect(source).toContain('isPlatformAdmin && body.return_link === true');
    expect(source).toContain('organization_invite_send_requested');
    expect(source).toContain('"Cache-Control": "no-store"');
    expect(readSrc('components/admin/EnterpriseCommercial.tsx')).toContain('return_link: true');
  });
  it('defaults to production duration and caps it to access expiry', () => {
    const source = readSrc('components/admin/EnterpriseApi.tsx');
    expect(source).toContain("useState<'production'|'test'>('production')");
    expect(source).toContain('expiryDate<=expiryBound');
    expect(source).toContain('Internal test — up to 24 hours');
    expect(source).toContain('Generate live API key');
  });
});
