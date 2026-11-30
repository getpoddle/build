/**
 * Enterprise Invitation-Based Access — Security and Access Tests
 *
 * Verifies the invitation-gated registration model:
 * 1. Signup gate: the signup edge function requires a live invitation for new
 *    accounts and never deletes or blocks existing users.
 * 2. First sign-in: no workspace is ever provisioned automatically.
 * 3. Workspace creation: unpaid users without an organization membership are
 *    refused (LICENCE_REQUIRED); no free trials are granted.
 * 4. Migration: invitation RPCs are SECURITY DEFINER, platform-admin aware,
 *    email-bound, and EXECUTE-restricted.
 * 5. Public surface: no public signup/trial CTAs remain; mandated sign-in
 *    messaging and Calendly demo link present.
 * 6. Customer protection: sign-in, password recovery, Stripe billing portal,
 *    and existing invitation acceptance paths are preserved.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

function readEdgeFunction(name: string): string {
  return readFileSync(join(process.cwd(), 'supabase', 'functions', name, 'index.ts'), 'utf-8');
}

function readSrc(rel: string): string {
  return readFileSync(join(process.cwd(), 'src', rel), 'utf-8');
}

function readMigration(name: string): string {
  return readFileSync(join(process.cwd(), 'supabase', 'migrations', name), 'utf-8');
}

// ─── 1. Signup gate ─────────────────────────────────────────────────────────

describe('signup-user invitation gate', () => {
  const source = readEdgeFunction('signup-user');

  it('checks both workspace and organization invites before creating a user', () => {
    expect(source).toContain('from("workspace_invites")');
    expect(source).toContain('from("organization_invites")');
    expect(source).toContain('.is("accepted_at", null)');
    expect(source).toContain('.gt("expires_at"');
  });

  it('rejects uninvited new registrations with INVITATION_REQUIRED (403)', () => {
    expect(source).toContain('INVITATION_REQUIRED');
    expect(source).toContain('status: 403');
    expect(source).toContain('Access is by invitation');
  });

  it('never deletes or blocks existing accounts (no delete call in signup path)', () => {
    expect(source).not.toContain('.delete()');
    expect(source).not.toContain('deleteUser');
    // Existing users fall through to duplicate handling, not the gate.
    expect(source).toMatch(/if \(!existingUser\)/);
  });

  it('uses the admin API for user creation with email unconfirmed', () => {
    expect(source).toContain('admin.createUser');
    expect(source).toContain('email_confirm: false');
  });

  it('normalizes email to lowercase before the gate', () => {
    expect(source).toMatch(/email\.trim\(\)\.toLowerCase\(\)/);
  });

  it('does not call the public auth signUp endpoint anywhere', () => {
    expect(source).not.toContain('auth.signUp');
    expect(source).not.toContain('/auth/v1/signup');
  });
});

// ─── 2. First sign-in never provisions ──────────────────────────────────────

describe('first-sign-in never creates workspaces', () => {
  const source = readEdgeFunction('first-sign-in');

  it('no longer inserts into workspaces or workspace_members', () => {
    expect(source).not.toContain('from("workspaces").insert');
    expect(source).not.toContain('from("workspace_members").insert');
    expect(source).not.toContain('.insert(');
  });

  it('only reports existing membership', () => {
    expect(source).toContain('from("workspace_members")');
    expect(source).toContain('.select("workspace_id")');
  });

  it('authenticates the caller via the Authorization header', () => {
    expect(source).toContain('auth.getUser');
    expect(source).toContain('Authorization');
  });
});

// ─── 3. Workspace creation licence gate ─────────────────────────────────────

describe('create-workspace licence gate', () => {
  const source = readEdgeFunction('create-workspace');

  it('refuses unpaid users without an organization (LICENCE_REQUIRED)', () => {
    expect(source).toContain('LICENCE_REQUIRED');
    expect(source).toContain('from("organization_members")');
    expect(source).toMatch(/if \(!isPaid\)/);
  });

  it('grants no free trial: no trial-limit constants or trial expiry helper', () => {
    expect(source).not.toContain('TRIAL_LIMIT');
    expect(source).not.toContain('trialExpiryISO');
  });

  it('keeps trial workspace count untouched (no increment)', () => {
    expect(source).not.toContain('trial_workspace_count');
  });

  it('still honours paid tiers, Stripe workspaces, beta and complimentary grants', () => {
    expect(source).toContain('"team"');
    expect(source).toContain('"business"');
    expect(source).toContain('"enterprise"');
    expect(source).toContain('stripe_subscription_id');
    expect(source).toContain('beta_access_grants');
    expect(source).toContain('complimentary_access_grants');
  });

  it('writes subscription_status active only for paid users; expiry is beta-only', () => {
    expect(source).toMatch(/isPaid \? "active" : "trialing"/);
    expect(source).toContain('hasBetaAccess ? betaGrant!.expires_at : null');
  });
});

// ─── 4. Migration: invitation RPCs ──────────────────────────────────────────

describe('invitation provisioning RPCs (migration)', () => {
  const migration = readMigration('20261130034708_20261130041200_enterprise_invitation_based_access.sql.sql');

  it('provision_org_member_invite is SECURITY DEFINER with pinned search_path', () => {
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.provision_org_member_invite\(/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path TO 'public'/);
  });

  it('allows platform admins (admins table) as callers', () => {
    expect(migration).toMatch(/FROM admins WHERE admins\.id = (v_uid|auth\.uid\(\))/);
  });

  it('requires org owner/admin role otherwise', () => {
    expect(migration).toMatch(/Only organization owners and admins can invite members/);
    expect(migration).toMatch(/m\.role IN \('owner', 'admin'\)/);
  });

  it('creates email-bound, 7-day, single-live invitations', () => {
    expect(migration).toContain("lower(trim(p_email))");
    expect(migration).toContain("now() + interval '7 days'");
    expect(migration).toContain('SET expires_at = now()');
    expect(migration).toMatch(/Single live invite per email per organization/);
  });

  it('rejects inviting existing members', () => {
    expect(migration).toContain('already a member of the organization');
  });

  it('EXECUTE is revoked from PUBLIC/anon and granted to authenticated only', () => {
    expect(migration).toMatch(/REVOKE EXECUTE ON FUNCTION public\.provision_org_member_invite\(uuid, text, text\) FROM PUBLIC, anon;/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.provision_org_member_invite\(uuid, text, text\) TO authenticated;/);
    expect(migration).toMatch(/REVOKE EXECUTE ON FUNCTION public\.provision_enterprise_organization\(text, uuid, text, text\) FROM PUBLIC, anon;/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.provision_enterprise_organization\(text, uuid, text, text\) TO authenticated;/);
  });

  it('provision_enterprise_organization is platform-admin only and never creates membership for the admin', () => {
    expect(migration).toMatch(/Not authorized: platform administrator access required/);
    expect(migration).not.toMatch(/provision_enterprise_organization[\s\S]*INSERT INTO organization_members/s);
  });

  it('links the enterprise account without touching licence status', () => {
    expect(migration).toMatch(/enterprise_accounts\s*\n\s*SET organization_id/);
    expect(migration).not.toMatch(/enterprise_licences[\s\S]*status/);
  });
});

// ─── 4b. Before User Created auth hook (GoTrue-layer gate) ──────────────────

describe('before_user_created_invitation_check auth hook', () => {
  const hook = readMigration('20261130041344_20261130074500_before_user_created_invitation_check.sql.sql');

  it('is named and shaped per the Before User Created hook spec', () => {
    expect(hook).toMatch(/CREATE OR REPLACE FUNCTION public\.before_user_created_invitation_check\(event jsonb\)\s*\nRETURNS jsonb/);
    expect(hook).toMatch(/LANGUAGE plpgsql/);
  });

  it('allows creation with an empty decision object; rejects with an error object', () => {
    expect(hook).toMatch(/RETURN '\{\}'::jsonb/);
    expect(hook).toMatch(/jsonb_build_object\(\s*'error',/);
    expect(hook).toContain("'http_code', 403");
  });

  it('reads the email from event->user->>email and fails closed on missing email', () => {
    expect(hook).toContain("event -> 'user' ->> 'email'");
    expect(hook).toMatch(/IF v_email IS NULL OR v_email = '' THEN\s*\n\s*RETURN v_reject/);
  });

  it('requires a live invitation: pending, unexpired, case-insensitive', () => {
    expect(hook).toMatch(/oi\.accepted_at IS NULL/);
    expect(hook).toMatch(/oi\.expires_at > now\(\)/);
    expect(hook).toMatch(/wi\.accepted_at IS NULL/);
    expect(hook).toMatch(/wi\.expires_at > now\(\)/);
    expect(hook).toMatch(/lower\(btrim\(oi\.invited_email\)\) = v_email/);
    expect(hook).toMatch(/lower\(btrim\(wi\.invited_email\)\) = v_email/);
  });

  it('lets existing users through (sign-in, password recovery, identity linking)', () => {
    expect(hook).toMatch(/FROM auth\.users u WHERE lower\(u\.email\) = v_email/);
    expect(hook).toMatch(/RETURN '\{\}'::jsonb;\s*\n\s*END IF;\s*\n\s*-- Otherwise require a live invitation/s);
  });

  it('carries the professional invitation-only rejection message with the demo link', () => {
    expect(hook).toContain('Poddle is available by invitation only.');
    expect(hook).toContain('calendly.com/olu-poddleme/30min');
  });

  it('never mutates data: no insert/update/delete of invites, members or licences', () => {
    expect(hook).not.toMatch(/INSERT INTO|UPDATE |DELETE FROM/);
    expect(hook).not.toContain('accepted_at =');
    expect(hook).not.toContain('organization_members');
    expect(hook).not.toContain('enterprise_licences');
  });

  it('does not trust user-supplied metadata as authorization', () => {
    expect(hook).not.toContain('user_metadata');
    expect(hook).not.toContain('app_metadata');
  });

  it('is SECURITY DEFINER with a pinned empty search_path', () => {
    expect(hook).toMatch(/SECURITY DEFINER/);
    expect(hook).toMatch(/SET search_path = ''/);
  });

  it('EXECUTE is granted to supabase_auth_admin and revoked from PUBLIC/anon/authenticated', () => {
    expect(hook).toMatch(/GRANT EXECUTE ON FUNCTION public\.before_user_created_invitation_check\(jsonb\) TO supabase_auth_admin;/);
    expect(hook).toMatch(/REVOKE EXECUTE ON FUNCTION public\.before_user_created_invitation_check\(jsonb\) FROM PUBLIC, anon, authenticated;/);
  });
});

// ─── 5. Public surface: CTAs and mandated copy ──────────────────────────────

describe('public surface — no public signup CTAs', () => {
  const nav = readSrc('components/Navigation.tsx');
  const guestHome = readSrc('pages/GuestHome.tsx');
  const authPage = readSrc('pages/Auth.tsx');

  it('Navigation no longer offers Join/Sign Up', () => {
    expect(nav).not.toMatch(/Join [Ff]ree|Sign [Uu]p|Create [Aa]ccount/);
  });

  it('Navigation keeps Sign in and Book a Demo (Calendly)', () => {
    expect(nav).toContain('Sign in');
    expect(nav).toContain('Book a Demo');
    expect(nav).toContain('CALENDLY_DEMO_URL');
  });

  it('GuestHome uses Book a Demo / Request a Pilot instead of Get Started', () => {
    expect(guestHome).toContain('Book a Demo');
    expect(guestHome).toContain('Request a Pilot');
    expect(guestHome).not.toMatch(/Get [Ss]tarted|Start [Ff]ree|free trial/i);
  });

  it('Auth page carries the exact mandated messaging', () => {
    expect(authPage).toContain('Welcome to Poddle');
    expect(authPage).toContain("Sign in to your organization's decision governance workspace.");
    expect(authPage).toContain('New to Poddle? Poddle is available through enterprise licensing and authorized pilot programmes.');
    expect(authPage).toContain('Book a Demo');
  });

  it('signup form exists only behind a pending invitation (sessionStorage)', () => {
    expect(authPage).toContain('pendingInviteToken');
    expect(authPage).toContain('pendingOrgInviteToken');
    // A guest without a pending invite sees only the sign-in view initially.
    expect(authPage).toMatch(/hasPendingInvite\(\) \? 'signup' : 'signin'/);
  });

  it('trial copy removed from workspace surfaces', () => {
    const workspaces = readSrc('pages/Workspaces.tsx');
    const createWorkspace = readSrc('components/CreateWorkspace.tsx');
    expect(workspaces).not.toMatch(/7-day|No credit card|3 free workspaces/i);
    expect(createWorkspace).not.toMatch(/7-day full-feature trial|trial workspaces remaining/i);
  });

  it('index.html static content references invitation-based access and Calendly', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf-8');
    expect(html).toContain('enterprise licensing and authorized pilot programmes');
    expect(html).toContain('calendly.com/olu-poddleme/30min');
    expect(html).not.toMatch(/Sign up free|Get started free|No credit card/i);
  });
});

// ─── 6. Existing customer protection ────────────────────────────────────────

describe('existing customer protection', () => {
  it('sign-in by password is unchanged', () => {
    const ctx = readSrc('contexts/AuthContext.tsx');
    expect(ctx).toContain('signInWithPassword');
  });

  it('password recovery flow is preserved', () => {
    const auth = readSrc('pages/Auth.tsx');
    expect(auth).toContain('send-password-reset');
    expect(auth).toContain('Send Reset Link');
  });

  it('Stripe billing portal access is preserved', () => {
    const profile = readSrc('pages/Profile.tsx');
    const settings = readSrc('pages/WorkspaceSettings.tsx');
    expect(profile).toContain('create-billing-portal');
    expect(settings).toContain('create-billing-portal');
  });

  it('workspace and organization invitation acceptance paths are untouched', () => {
    expect(existsSync(join(process.cwd(), 'supabase', 'functions', 'accept-workspace-invite', 'index.ts'))).toBe(true);
    const joinOrg = readSrc('pages/JoinOrganization.tsx');
    expect(joinOrg).toContain('accept_organization_invite');
  });

  it('pending invite routing after login is preserved', () => {
    const app = readSrc('App.tsx');
    expect(app).toContain("sessionStorage.getItem('pendingInviteToken')");
    expect(app).toContain("sessionStorage.getItem('pendingOrgInviteToken')");
    const ctx = readSrc('contexts/AuthContext.tsx');
    expect(ctx).toContain('postLoginRedirect');
  });

  it('signOut still clears pending invite keys', () => {
    const ctx = readSrc('contexts/AuthContext.tsx');
    expect(ctx).toContain("sessionStorage.removeItem('pendingInviteToken')");
    expect(ctx).toContain("postLoginRedirect");
  });
});
