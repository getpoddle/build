import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20261218103641_repair_initial_organization_owner_handover.sql'), 'utf8');
describe('initial organization owner handover', () => {
  it('only bootstraps empty platform-owned organizations with a single authorized admin invite', () => {
    expect(migration).toContain("v_invite.role <> 'admin'");
    expect(migration).toContain('public.admins WHERE id=v_owner');
    expect(migration).toContain('public.admins WHERE id=v_invite.invited_by');
    expect(migration).toContain("i.role='admin'");
    expect(migration).toContain('<> 1');
    expect(migration).toContain('public.workspaces WHERE organization_id=v_invite.organization_id');
    expect(migration).toContain('public.organization_invites WHERE organization_id=v_invite.organization_id AND accepted_at IS NOT NULL');
  });
  it('uses the verified recipient, retains single-use and seat checks, and locks ownership before transfer', () => {
    expect(migration).toContain('email_confirmed_at IS NOT NULL');
    expect(migration).toContain('lower(v_user_email) IS DISTINCT FROM lower(v_invite.invited_email)');
    expect(migration).toContain('AND accepted_at IS NULL');
    expect(migration).toContain("delivery_status IS DISTINCT FROM 'cancelled'");
    expect(migration).toContain('IF v_seat_used > v_seat_max THEN');
    expect(migration).toContain('FOR UPDATE');
    expect(migration).toContain('WHERE id=v_invite.organization_id AND owner_id=v_owner');
    expect(migration).toContain("v_effective_role := 'owner'");
    expect(migration).toContain('initial_owner_handover');
    expect(migration).toContain('FROM PUBLIC, anon');
  });
  it('does not transfer established organization ownership', () => {
    expect(migration).toContain("v_invite.role NOT IN ('admin','member')");
    expect(migration).toContain('IF v_handover THEN');
    expect(migration).toContain("user_id=v_owner AND role='owner'");
  });
});
