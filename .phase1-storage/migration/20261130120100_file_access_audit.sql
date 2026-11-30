-- ============================================================================
-- Phase 1 — File Access Audit Infrastructure
-- Prepared 2026-11-30. NOT YET APPLIED — requires final approval.
-- Apply with: mcp__supabase__apply_migration (filename: 20261130120100_file_access_audit.sql)
-- ============================================================================

/*
# File-access audit infrastructure

1. Summary
Adds an append-only, server-controlled audit trail for file lifecycle events
across all four private-content buckets (post-attachments, marketplace-files,
decision-evidence, decision-outcome-evidence). Ordinary users can never insert,
update or delete audit rows; writes happen only inside SECURITY DEFINER
functions whose caller identity comes from auth.uid(). Regular users may read
audit rows for their own workspaces.

2. New table `public.file_access_audit`
- `id` uuid PK — unique event id.
- `actor_id` uuid — the authenticated caller (from auth.uid(), never a param).
- `organization_id` uuid NULL — resolved from the workspace when known.
- `workspace_id` uuid NULL — workspace scope when the event has one.
- `resource_id` text NULL — evidence-file id or object path reference.
- `bucket` text NOT NULL — storage bucket name.
- `action` text NOT NULL — one of: upload, download_authorized,
  signed_url_issued, replace, delete, evidence_linked, evidence_unlinked,
  access_denied, privileged_access.
- `authorization_outcome` text NOT NULL — 'allowed' or 'denied'.
- `purpose` text NULL — declared access purpose for privileged operations.
- `correlation_id` text NULL — request correlation id supplied by the caller.
- `details` jsonb NOT NULL DEFAULT '{}' — metadata only: file names, sizes,
  mime types, error classes. NEVER file contents, signed URLs, or tokens.
- `created_at` timestamptz NOT NULL DEFAULT now() — event timestamp.

3. New SECURITY DEFINER functions
- `public.log_file_access(p_bucket, p_action, p_authorization_outcome,
  p_workspace_id, p_resource_id, p_details, p_purpose, p_correlation_id)` —
  inserts one audit row; actor always auth.uid(); organization derived from the
  workspace; permission denied for anon.
- `public.file_access_audit_for_caller()` — returns audit rows for workspaces
  where the caller is a member (via is_workspace_member), or rows for their own
  actor_id when no workspace is involved.

4. Security changes
- RLS ENABLED on file_access_audit.
- INSERT/UPDATE/DELETE: no policies — denied for anon and authenticated
  (deny-by-default). Only SECURITY DEFINER functions (owner: postgres) write.
- SELECT: authenticated members see rows for their workspaces or their own
  actor. Anon: nothing.
- Grants: SELECT on the table is NOT granted to anon/authenticated (reads go
  through the function). EXECUTE on log_file_access granted to authenticated,
  revoked from anon and PUBLIC. EXECUTE on the reader granted to authenticated.
- Retention: NOT configured. A proposed policy (commented, disabled) is included
  below; it must be separately approved before any automatic deletion runs.

5. Integration
- Evidence link/unlink already write decision_events; this table adds the
  storage-level record. Uploads and downloads call log_file_access from the
  application after the storage operation completes (allowed) or fails
  authorization (denied). Frontend-supplied actor identity is ignored by the
  database function.

6. Rollback
DROP FUNCTION public.file_access_audit_for_caller();
DROP FUNCTION public.log_file_access(text,text,text,uuid,text,jsonb,text,text);
DROP TABLE public.file_access_audit;
(No other objects reference this table.)
*/

-- ── 1. Table ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.file_access_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL DEFAULT auth.uid(),
  organization_id uuid,
  workspace_id uuid,
  resource_id text,
  bucket text NOT NULL,
  action text NOT NULL CHECK (action IN (
    'upload','download_authorized','signed_url_issued','replace','delete',
    'evidence_linked','evidence_unlinked','access_denied','privileged_access')),
  authorization_outcome text NOT NULL CHECK (authorization_outcome IN ('allowed','denied')),
  purpose text,
  correlation_id text,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_file_access_audit_workspace
  ON public.file_access_audit (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_file_access_audit_actor
  ON public.file_access_audit (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_file_access_audit_bucket
  ON public.file_access_audit (bucket, created_at DESC);

ALTER TABLE public.file_access_audit ENABLE ROW LEVEL SECURITY;

-- ── 2. Writer function (server-controlled) ────────────────────────────────

CREATE OR REPLACE FUNCTION public.log_file_access(
  p_bucket text,
  p_action text,
  p_authorization_outcome text,
  p_workspace_id uuid DEFAULT NULL,
  p_resource_id text DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb,
  p_purpose text DEFAULT NULL,
  p_correlation_id text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_event_id uuid;
BEGIN
  v_actor := auth.uid();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required to log file access';
  END IF;
  IF p_action NOT IN ('upload','download_authorized','signed_url_issued','replace',
                      'delete','evidence_linked','evidence_unlinked','access_denied',
                      'privileged_access')
  OR p_authorization_outcome NOT IN ('allowed','denied') THEN
    RAISE EXCEPTION 'Invalid audit action or outcome';
  END IF;
  -- Resolve the organization from the workspace when one exists.
  IF p_workspace_id IS NOT NULL THEN
    SELECT organization_id INTO v_org FROM public.workspaces WHERE id = p_workspace_id;
  END IF;
  INSERT INTO public.file_access_audit
    (actor_id, organization_id, workspace_id, resource_id, bucket, action,
     authorization_outcome, purpose, correlation_id, details)
  VALUES
    (v_actor, v_org, p_workspace_id, p_resource_id, p_bucket, p_action,
     p_authorization_outcome, left(p_purpose, 500), left(p_correlation_id, 200),
     p_details)
  RETURNING id INTO v_event_id;
  RETURN v_event_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_file_access(text,text,text,uuid,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_file_access(text,text,text,uuid,text,jsonb,text,text) TO authenticated;

-- ── 3. Reader function (workspace-scoped) ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.file_access_audit_for_caller()
RETURNS SETOF public.file_access_audit
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT a.*
  FROM public.file_access_audit a
  WHERE a.actor_id = auth.uid()
     OR (a.workspace_id IS NOT NULL AND public.is_workspace_member(a.workspace_id, auth.uid()));
$$;

REVOKE EXECUTE ON FUNCTION public.file_access_audit_for_caller() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.file_access_audit_for_caller() TO authenticated;

-- ── 4. RLS policies (SELECT-only for authenticated; writes have no policy) ─

DROP POLICY IF EXISTS "file_access_audit_select_members" ON public.file_access_audit;
CREATE POLICY "file_access_audit_select_members"
ON public.file_access_audit FOR SELECT
TO authenticated
USING (
  actor_id = auth.uid()
  OR (workspace_id IS NOT NULL AND public.is_workspace_member(workspace_id, auth.uid()))
);

-- ── 5. Retention framework (PROPOSED ONLY — not enabled) ──────────────────
-- Requires separate approval before activation. Example shape:
-- CREATE EXTENSION IF NOT EXISTS pg_cron;
-- SELECT cron.schedule('file-audit-retention', '0 3 * * *',
--   $$DELETE FROM public.file_access_audit
--     WHERE created_at < now() - interval '365 days'$$);
-- Configurable retention period stored in a settings row; nothing deletes
-- audit records automatically until this framework is approved.

-- ── 6. Grants ─────────────────────────────────────────────────────────────
-- Table-level: no CRUD grants to anon/authenticated. SELECT flows through the
-- SECURITY DEFINER reader; writes flow through the writer function. Only
-- service_role retains direct table access for infrastructure needs.
GRANT SELECT ON public.file_access_audit TO service_role;
