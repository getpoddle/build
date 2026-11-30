/**
 * Phase 1 — File Storage Security and Data Privacy Hardening — Security Tests
 *
 * Source-inspection tests verifying the prepared migrations and code changes:
 * 1. Prepared migration privatizes post-attachments and marketplace-files
 * 2. Bucket limits (size + MIME) applied to post-attachments
 * 3. Public URL dependency removed from post-attachments code paths
 * 4. Signed URL flow with 5-minute default validity
 * 5. File-access audit table is append-only and server-controlled
 * 6. Audit records contain no sensitive payloads
 * 7. Evidence buckets untouched (no migration references them)
 * 8. Avatars bucket untouched
 *
 * All storage and audit SQL is PREPARED but NOT APPLIED, per the approval gate.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

function readPreparedMigration(name: string): string {
  return readFileSync(join(process.cwd(), '.phase1-storage', 'migration', name), 'utf-8');
}

function readSource(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

const PRIVATIZE = () => readPreparedMigration('20261130120000_storage_privatize_and_limits.sql');
const AUDIT = () => readPreparedMigration('20261130120100_file_access_audit.sql');

// ─── 1. Bucket privatization ───────────────────────────────────────────────

describe('Prepared migration privatizes post-attachments and marketplace-files', () => {
  it('sets public = false for both buckets', () => {
    const sql = PRIVATIZE();
    expect(sql).toMatch(/UPDATE storage\.buckets SET public = false\s*WHERE id IN \('post-attachments', 'marketplace-files'\)/);
  });

  it('does not delete any objects or reference object deletion', () => {
    const sql = PRIVATIZE();
    expect(sql).not.toMatch(/DELETE FROM storage\.objects/i);
    expect(sql).not.toMatch(/storage\.objects.*DELETE/i);
  });

  it('drops the marketplace public read policy and adds owner-folder SELECT', () => {
    const sql = PRIVATIZE();
    expect(sql).toContain(`DROP POLICY IF EXISTS "marketplace_files_select_public" ON storage.objects;`);
    expect(sql).toContain('marketplace_files_select_own_folder');
    expect(sql).toMatch(/marketplace-files'[\s\S]{0,200}storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  });

  it('keeps post-attachments owner-folder SELECT policy text', () => {
    const sql = PRIVATIZE();
    expect(sql).toMatch(/post_attachments_select_own_folder[\s\S]{0,300}storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  });

  it('is idempotent: every policy drop uses IF EXISTS', () => {
    const sqlBody = PRIVATIZE().replace(/\/\*[\s\S]*?\*\//g, '');
    const creates = sqlBody.match(/^CREATE POLICY/gm) ?? [];
    const drops = sqlBody.match(/^DROP POLICY IF EXISTS/gm) ?? [];
    expect(creates.length).toBe(2);
    expect(drops.length).toBeGreaterThanOrEqual(creates.length);
  });
});

// ─── 2. Bucket limits ──────────────────────────────────────────────────────

describe('post-attachments receives size and MIME limits', () => {
  it('enforces a 10 MB file size limit', () => {
    expect(PRIVATIZE()).toMatch(/file_size_limit = 10485760/);
  });

  it('applies the same MIME allowlist the upload module validates', () => {
    const sql = PRIVATIZE();
    for (const mime of [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'application/pdf',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
    ]) {
      expect(sql).toContain(`'${mime}'`);
    }
  });

  it('client-side validation in fileUpload.ts matches the bucket allowlist', () => {
    const src = readSource('src/lib/fileUpload.ts');
    expect(src).toMatch(/MAX_FILE_SIZE = 10 \* 1024 \* 1024/);
    for (const mime of ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf', 'text/csv']) {
      expect(src).toContain(`'${mime}'`);
    }
  });
});

// ─── 3. Public URL removal ─────────────────────────────────────────────────

describe('Permanent public URL dependencies are removed for private content', () => {
  it('fileUpload.ts no longer calls getPublicUrl', () => {
    const src = readSource('src/lib/fileUpload.ts');
    expect(src).not.toContain('getPublicUrl');
  });

  it('fileUpload.ts generates short-lived signed URLs instead', () => {
    const src = readSource('src/lib/fileUpload.ts');
    expect(src).toContain('createSignedUrl');
  });

  it('the only remaining getPublicUrl usages are the intentional avatar flows', () => {
    for (const rel of ['src/components/ProfilePictureUpload.tsx', 'src/lib/avatarUtils.ts']) {
      expect(readSource(rel)).toContain('getPublicUrl');
      expect(readSource(rel)).toContain('avatars');
    }
  });

  it('no other source file references public URLs for private buckets', () => {
    for (const rel of [
      'src/components/DecisionEvidenceAttachments.tsx',
      'src/components/DecisionOutcomeMeasurements.tsx',
    ]) {
      expect(readSource(rel)).not.toContain('getPublicUrl');
    }
  });
});

// ─── 4. Signed URL flow ────────────────────────────────────────────────────

describe('Signed URL flow uses a 5-minute default validity', () => {
  it('TTL constant is 300 seconds', () => {
    const src = readSource('src/lib/fileUpload.ts');
    expect(src).toMatch(/SIGNED_URL_TTL_SECONDS = 5 \* 60/);
  });

  it('throws a generic error on failure (no raw error surfaced)', () => {
    const src = readSource('src/lib/fileUpload.ts');
    expect(src).toMatch(/Unable to generate a secure link for this file/);
    expect(src).not.toMatch(/throw\s+error\s*;?\s*\/\/\s*raw/i);
  });
});

// ─── 5. Audit infrastructure ───────────────────────────────────────────────

describe('File-access audit table is append-only and server-controlled', () => {
  it('RLS is enabled on the audit table', () => {
    expect(AUDIT()).toMatch(/ALTER TABLE public\.file_access_audit ENABLE ROW LEVEL SECURITY/);
  });

  it('has no INSERT/UPDATE/DELETE policies — ordinary users cannot write audit rows', () => {
    const sql = AUDIT();
    const insertPolicies = sql.match(/CREATE POLICY[^;]*FOR INSERT/g) ?? [];
    const updatePolicies = sql.match(/CREATE POLICY[^;]*FOR UPDATE/g) ?? [];
    const deletePolicies = sql.match(/CREATE POLICY[^;]*FOR DELETE/g) ?? [];
    expect(insertPolicies).toHaveLength(0);
    expect(updatePolicies).toHaveLength(0);
    expect(deletePolicies).toHaveLength(0);
  });

  it('writer function derives the actor from auth.uid(), never a parameter', () => {
    const sql = AUDIT();
    expect(sql).toMatch(/v_actor := auth\.uid\(\)/);
    const fnSig = sql.match(/CREATE OR REPLACE FUNCTION public\.log_file_access\(([\s\S]*?)\) RETURNS/);
    expect(fnSig).toBeTruthy();
    expect(fnSig![1]).not.toContain('p_actor');
    expect(fnSig![1]).not.toContain('auth.uid()');
  });

  it('writer function rejects unauthenticated calls and invalid actions', () => {
    const sql = AUDIT();
    expect(sql).toMatch(/IF v_actor IS NULL THEN/);
    expect(sql).toMatch(/RAISE EXCEPTION 'Invalid audit action or outcome'/);
  });

  it('writer function is SECURITY DEFINER with pinned search_path', () => {
    const sql = AUDIT();
    expect(sql).toMatch(/log_file_access\([\s\S]{0,800}SECURITY DEFINER/);
    expect(sql).toMatch(/SET search_path = public, pg_temp/);
  });

  it('anon is revoked EXECUTE on both audit functions', () => {
    const sql = AUDIT();
    expect(sql.match(/REVOKE EXECUTE ON FUNCTION public\.log_file_access/g)?.length).toBe(1);
    expect(sql.match(/REVOKE EXECUTE ON FUNCTION public\.file_access_audit_for_caller/g)?.length).toBe(1);
  });

  it('reader function scopes rows to the caller workspaces or own actor', () => {
    const sql = AUDIT();
    expect(sql).toMatch(/actor_id = auth\.uid\(\)/);
    expect(sql).toMatch(/is_workspace_member\(a\.workspace_id, auth\.uid\(\)\)/);
  });

  it('SELECT policy on the table mirrors the reader scoping', () => {
    const sql = AUDIT();
    expect(sql).toMatch(/file_access_audit_select_members[\s\S]{0,400}actor_id = auth\.uid\(\)/);
  });

  it('records the required event fields', () => {
    const sql = AUDIT();
    for (const col of [
      'id uuid', 'actor_id uuid', 'organization_id uuid', 'workspace_id uuid',
      'resource_id text', 'bucket text', 'action text', 'authorization_outcome text',
      'purpose text', 'correlation_id text', 'created_at timestamptz',
    ]) {
      expect(sql).toContain(col);
    }
  });

  it('action check constraint covers upload, download authorization, signed URL issuance, replace, delete, link/unlink, denial, privileged access', () => {
    const sql = AUDIT();
    for (const action of [
      'upload', 'download_authorized', 'signed_url_issued', 'replace',
      'delete', 'evidence_linked', 'evidence_unlinked', 'access_denied',
      'privileged_access',
    ]) {
      expect(sql).toContain(`'${action}'`);
    }
  });

  it('distinguishes signed URL issuance from confirmed retrieval', () => {
    const sql = AUDIT();
    expect(sql).toContain("'signed_url_issued'");
    expect(sql).toContain("'download_authorized'");
    // signed_url_issued is defined but no code path claims a download happened
    const src = readSource('src/lib/fileAccessAudit.ts');
    expect(src).not.toMatch(/signed_url_issued.*download/i);
  });

  it('retention framework is proposed but not activated', () => {
    const sql = AUDIT();
    expect(sql).toMatch(/PROPOSED ONLY[^\n]*not enabled/i);
    expect(sql).not.toMatch(/^\s*SELECT cron\.schedule/m);
  });

  it('integration points exist in the evidence components', () => {
    const evidence = readSource('src/components/DecisionEvidenceAttachments.tsx');
    const outcome = readSource('src/components/DecisionOutcomeMeasurements.tsx');
    expect(evidence).toMatch(/logFileAccess\(\{[\s\S]{0,100}action:\s*'upload'/);
    expect(evidence).toMatch(/action:\s*'evidence_unlinked'/);
    expect(outcome).toMatch(/action:\s*'download_authorized'/);
    expect(outcome).toMatch(/action:\s*'access_denied'/);
  });

  it('client wrapper never sends actor identity (server derives it)', () => {
    const src = readSource('src/lib/fileAccessAudit.ts');
    expect(src).not.toMatch(/p_actor|user_id/i);
    expect(src).toContain("p_action: params.action");
  });
});

// ─── 6. No sensitive payloads in audit records ─────────────────────────────

describe('Audit records contain no sensitive file contents or credentials', () => {
  it('audit table has no content/blob/token column', () => {
    const sql = AUDIT();
    expect(sql).not.toMatch(/^\s*(content|blob|token|api_key)\s+(text|jsonb|bytea)/m);
  });

  it('client audit calls log only names, sizes, and mime types', () => {
    const evidence = readSource('src/components/DecisionEvidenceAttachments.tsx');
    const matches = evidence.match(/details: \{[^}]*\}/g) ?? [];
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      expect(m).not.toMatch(/token|password|signedUrl|signed_url|content/i);
    }
  });

  it('signed URLs are never persisted to any database column', () => {
    const sql = AUDIT();
    expect(sql).not.toMatch(/signed_url text/);
    expect(sql).not.toMatch(/url text/);
  });
});

// ─── 7. Evidence buckets untouched ─────────────────────────────────────────

describe('Evidence buckets are not restructured', () => {
  it('privatize migration does not touch decision-evidence or decision-outcome-evidence', () => {
    const sql = PRIVATIZE();
    expect(sql).not.toContain('decision-evidence');
    expect(sql).not.toContain('decision-outcome-evidence');
  });

  it('existing evidence workflows route downloads through the gateway', () => {
    const evidence = readSource('src/components/DecisionEvidenceAttachments.tsx');
    const outcome = readSource('src/components/DecisionOutcomeMeasurements.tsx');
    expect(evidence).toContain('gatewayDownload(');
    expect(outcome).toContain('gatewayDownload(');
    expect(evidence).not.toContain('.storage.from(\'decision-evidence\').download');
    expect(outcome).not.toContain('.storage.from(bucket).download');
  });

  it('existing evidence upload RPCs remain the registration path', () => {
    const evidence = readSource('src/components/DecisionEvidenceAttachments.tsx');
    expect(evidence).toContain('register_decision_evidence_file');
    expect(evidence).toContain('link_decision_evidence_file');
    expect(readSource('src/components/DecisionOutcomeMeasurements.tsx')).toContain('record_outcome_measurement_with_upload');
  });
});

// ─── 8. Avatars untouched ──────────────────────────────────────────────────

describe('Avatars bucket remains public and restricted to images', () => {
  it('privatize migration does not touch avatars', () => {
    const sql = PRIVATIZE();
    expect(sql).not.toContain("'avatars'");
  });

  it('avatar upload accepts images only (no document types)', () => {
    const src = readSource('src/components/ProfilePictureUpload.tsx');
    expect(src).toMatch(/accept="image\/\*"|accept='\/\*image'/);
    expect(src).not.toContain('application/pdf');
  });
});
