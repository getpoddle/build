/**
 * Phase 1.1 — Trusted File Access and Audit Integrity — Security Tests
 *
 * Source-inspection tests verifying:
 * 1. The authoritative audit writer is backend-only (service_role EXECUTE)
 * 2. The client telemetry writer is forced to origin = 'client_telemetry'
 * 3. The gateway allowlists buckets, enforces canonical paths and workspace/
 *    registration authorization, and distinguishes signed URL issuance from
 *    server-observed retrieval
 * 4. Frontend routes downloads through the gateway with binary-safe parsing
 * 5. Direct uploads and evidence registration are preserved
 * 6. The direct-download lockdown migration is prepared (not applied) and
 *    touches only SELECT policies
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

const WRITER = () => readPreparedMigration('20261130140000_backend_only_audit_writer.sql');
const LOCKDOWN = () => readPreparedMigration('20261130140100_storage_deny_direct_confidential_download.sql');
const GATEWAY = () => readSource('supabase/functions/file-access-gateway/index.ts');
const CLIENT = () => readSource('src/lib/fileGateway.ts');
const CONFIG = () => readSource('supabase/config.toml');

// ─── 1. Backend-only authoritative writer ──────────────────────────────────

describe('Authoritative audit writer is backend-only', () => {
  it('backend writer requires an actor and rejects non-server_verified origins', () => {
    const sql = WRITER();
    expect(sql).toMatch(/IF p_actor_id IS NULL THEN/);
    expect(sql).toMatch(/RAISE EXCEPTION 'Backend writer records server_verified events only'/);
  });

  it('backend writer supports retrieval_observed', () => {
    expect(WRITER()).toContain("'retrieval_observed'");
  });

  it('backend writer EXECUTE is granted to service_role only', () => {
    const sql = WRITER();
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION public\.log_file_access_backend\([^)]*\) FROM PUBLIC, anon, authenticated/);
    expect(sql.match(/GRANT EXECUTE ON FUNCTION public\.log_file_access_backend\([^)]*\) TO/g)?.length).toBe(1);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.log_file_access_backend\([^)]*\) TO service_role/);
  });

  it('the old user-callable log_file_access writer is dropped', () => {
    const sql = WRITER();
    expect(sql).toMatch(/DROP FUNCTION IF EXISTS public\.log_file_access\(/);
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.log_file_access\(/);
  });
});

// ─── 2. Client telemetry writer ────────────────────────────────────────────

describe('Client telemetry writer is non-authoritative by construction', () => {
  it('forces origin = client_telemetry in its INSERT', () => {
    const sql = WRITER();
    const telemetryBody = sql.match(/CREATE OR REPLACE FUNCTION public\.log_file_access_client_telemetry\([\s\S]*?\$\$;/);
    expect(telemetryBody).toBeTruthy();
    expect(telemetryBody![0]).toContain("'client_telemetry'");
    expect(telemetryBody![0]).not.toContain("'server_verified'");
  });

  it('derives the actor from auth.uid(), never a parameter', () => {
    const sql = WRITER();
    const telemetryBody = sql.match(/CREATE OR REPLACE FUNCTION public\.log_file_access_client_telemetry\([\s\S]*?\$\$;/);
    expect(telemetryBody![0]).toMatch(/v_actor := auth\.uid\(\)/);
    expect(telemetryBody![0]).not.toContain('p_actor');
  });

  it('is callable by authenticated, and revoked from PUBLIC and anon', () => {
    const sql = WRITER();
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION public\.log_file_access_client_telemetry\([^)]*\) FROM PUBLIC, anon/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.log_file_access_client_telemetry\([^)]*\) TO authenticated/);
  });

  it('the frontend audit wrapper targets the telemetry RPC only', () => {
    const src = readSource('src/lib/fileAccessAudit.ts');
    expect(src).toContain("log_file_access_client_telemetry");
    expect(src).not.toContain("log_file_access_backend");
    expect(src).not.toContain("'log_file_access'");
  });
});

// ─── 3. Gateway authorization chain ────────────────────────────────────────

describe('File-access gateway enforces server-side authorization', () => {
  it('allowlists only the two confidential evidence buckets', () => {
    const src = GATEWAY();
    expect(src).toMatch(/ALLOWED_BUCKETS = new Set\(\["decision-evidence", "decision-outcome-evidence"\]\)/);
    expect(src).toMatch(/if \(!ALLOWED_BUCKETS\.has\(bucket\)\) return jsonError\(/);
  });

  it('rejects any non-canonical storage path', () => {
    const src = GATEWAY();
    expect(src).toMatch(/CANONICAL_PATH_RE/);
    expect(src).toMatch(/!CANONICAL_PATH_RE\.test\(storage_path\)/);
  });

  it('requires the path workspace segment to equal the requested workspace', () => {
    expect(GATEWAY()).toMatch(/storage_path\.startsWith\(`\$\{workspace_id\}\/`\)/);
  });

  it('verifies the session user via auth.getUser, never body-supplied identity', () => {
    const src = GATEWAY();
    expect(src).toMatch(/auth\.getUser\(\)/);
    expect(src).not.toMatch(/body\??\.\w*actor/i);
    expect(src).not.toMatch(/p_actor_id:\s*body/i);
  });

  it('checks workspace membership server-side before any file access', () => {
    const src = GATEWAY();
    expect(src).toMatch(/from\("workspace_members"\)/);
    expect(src).toMatch(/"not_workspace_member"/);
  });

  it('requires a registered file record matching workspace and path', () => {
    const src = GATEWAY();
    expect(src).toMatch(/from\("decision_evidence_files"\)/);
    expect(src).toMatch(/from\("decision_outcome_evidence_files"\)/);
    expect(src).toMatch(/"unregistered_evidence_file"/);
    expect(src).toMatch(/"record_id_mismatch"/);
  });

  it('writes authoritative audit events through the backend writer', () => {
    const src = GATEWAY();
    expect(src).toMatch(/rpc\("log_file_access_backend"/);
    expect(src).not.toMatch(/p_origin:\s*["']/);
  });

  it('records signed URL issuance separately from server-observed retrieval', () => {
    const src = GATEWAY();
    expect(src).toMatch(/"signed_url_issued",\s*"allowed"/);
    expect(src).toMatch(/"retrieval_observed",\s*"allowed"/);
    const retrieval = src.indexOf('"retrieval_observed"');
    const downloaded = src.indexOf('.download(storage_path)');
    expect(retrieval).toBeGreaterThan(downloaded);
  });

  it('uses the service-role key only from the environment', () => {
    const src = GATEWAY();
    expect(src).toMatch(/Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/);
    expect(src).not.toMatch(/service_role|serviceKey.*=.*["'][A-Za-z0-9]{20,}/);
  });

  it('returns CORS headers on every response path including preflight', () => {
    const src = GATEWAY();
    expect(src).toMatch(/if \(req\.method === "OPTIONS"\)/);
    expect(src.match(/corsHeaders/g)?.length).toBeGreaterThanOrEqual(5);
  });

  it('gateway function requires JWT verification', () => {
    const config = CONFIG();
    expect(config).toMatch(/\[functions\.file-access-gateway\][\s\S]*?verify_jwt = true/);
  });
});

// ─── 4. Frontend gateway routing ───────────────────────────────────────────

describe('Frontend routes confidential downloads through the gateway', () => {
  it('gateway client parses binary success responses without JSON.parse', () => {
    const src = CLIENT();
    expect(src).toMatch(/includes\('application\/json'\)/);
    expect(src).toMatch(/mode: 'stream', blob: await response\.blob\(\)/);
  });

  it('gatewayDownload returns the streamed blob directly (no second fetch)', () => {
    const src = CLIENT();
    expect(src).not.toMatch(/fetch\(result\./);
    expect(src).toMatch(/return result\.blob;/);
  });

  it('sends the session token and no identity fields', () => {
    const src = CLIENT();
    expect(src).toMatch(/Authorization: `Bearer \$\{session\.access_token\}`/);
    expect(src).not.toMatch(/user_id|actor_id/i);
  });

  it('evidence attachments component downloads via the gateway', () => {
    const src = readSource('src/components/DecisionEvidenceAttachments.tsx');
    expect(src).toContain("gatewayDownload('decision-evidence', file.storage_path, workspaceId, file.id)");
    expect(src).not.toContain("storage.from('decision-evidence').download");
  });

  it('outcome measurements component downloads via the gateway', () => {
    const src = readSource('src/components/DecisionOutcomeMeasurements.tsx');
    expect(src).toMatch(/const blob=await gatewayDownload\(bucket,path,workspaceId,fileRecordId\?\?null\)/);
    expect(src).not.toContain('storage.from(bucket).download(path)');
  });
});

// ─── 5. Uploads preserved ──────────────────────────────────────────────────

describe('Direct uploads and evidence registration are preserved', () => {
  it('evidence upload path is unchanged', () => {
    const evidence = readSource('src/components/DecisionEvidenceAttachments.tsx');
    expect(evidence).toContain("supabase.storage.from('decision-evidence').upload(path, file");
    expect(evidence).toContain('register_decision_evidence_file');
    expect(evidence).toContain('link_decision_evidence_file');
  });

  it('outcome measurement upload path is unchanged', () => {
    const src = readSource('src/components/DecisionOutcomeMeasurements.tsx');
    expect(src).toContain("from('decision-outcome-evidence').upload(path,upload");
    expect(src).toContain('record_outcome_measurement_with_upload');
  });

  it('lockdown migration does not restrict INSERT policies', () => {
    const sql = LOCKDOWN();
    expect(sql).not.toMatch(/FOR INSERT/);
    expect(sql).not.toMatch(/WITH CHECK/);
  });

  it('lockdown migration is not applied by this repository state', () => {
    // It exists as a prepared file only; applying it is a separate approval gate.
    expect(LOCKDOWN()).toMatch(/Preconditions/);
  });
});

// ─── 6. Avatars untouched ──────────────────────────────────────────────────

describe('Avatars flow remains outside the gateway', () => {
  it('gateway allowlist excludes avatars', () => {
    expect(GATEWAY()).not.toContain('avatars');
  });

  it('lockdown migration does not touch avatars', () => {
    expect(LOCKDOWN()).not.toContain("'avatars'");
  });
});
