/*
# Backend-only audit writer and server-verified event marking

1. Plain-English summary
   The existing `log_file_access()` function is callable by any signed-in user,
   which means a user can fabricate audit records (e.g. claim a download that
   never happened). This migration:
   - Renames the user-callable writer to `log_file_access_client_telemetry()`
     and forces every record it creates to be marked `origin = 'client_telemetry'`
     (non-authoritative, informational only).
   - Adds a new backend-only writer `log_file_access_backend(p_actor_id, ...)`
     that requires a non-null actor and a backend origin; EXECUTE is granted
     ONLY to `service_role`, so only trusted server code (the file-access
     gateway Edge Function) can create authoritative records.
   - Adds a `retrieval_observed` action (file streamed by the gateway) and an
     `origin` column distinguishing `server_verified` vs `client_telemetry`.
   - Backend records default to `origin = 'server_verified'`.

2. Modified objects
   - `public.file_access_audit`: new nullable column `origin text`
     (values 'server_verified' | 'client_telemetry'), new action value
     `retrieval_observed`.
   - `log_file_access` is DROPPED and replaced by the two functions below.

3. Security
   - `REVOKE EXECUTE` on the backend writer from PUBLIC/anon/authenticated;
     `GRANT EXECUTE` to `service_role` only.
   - The telemetry writer keeps `authenticated` EXECUTE (it now writes only
     telemetry rows; the server treats them as non-authoritative).
   - RLS, grants and the SELECT policy on the table are unchanged.

4. Idempotency / rollback
   - Uses IF NOT EXISTS / drop-before-create.
   - Rollback: recreate `log_file_access` (body preserved in Phase 1 report
     section 4), drop the new functions and column, restore the CHECK.
*/

-- ── 1. Column + action vocabulary ────────────────────────────────────────────
ALTER TABLE public.file_access_audit ADD COLUMN IF NOT EXISTS origin text;
UPDATE public.file_access_audit SET origin = 'server_verified' WHERE origin IS NULL
  AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.file_access_audit'::regclass AND attname = 'origin' AND NOT atthasdef);
ALTER TABLE public.file_access_audit DROP CONSTRAINT IF EXISTS file_access_audit_action_check;
ALTER TABLE public.file_access_audit ADD CONSTRAINT file_access_audit_action_check
  CHECK (action IN ('upload','download_authorized','signed_url_issued','retrieval_observed',
                    'replace','delete','evidence_linked','evidence_unlinked','access_denied',
                    'privileged_access'));
ALTER TABLE public.file_access_audit DROP CONSTRAINT IF EXISTS file_access_audit_origin_check;
ALTER TABLE public.file_access_audit ADD CONSTRAINT file_access_audit_origin_check
  CHECK (origin IN ('server_verified','client_telemetry'));

-- ── 2. Drop the old user-callable writer ─────────────────────────────────────
DROP FUNCTION IF EXISTS public.log_file_access(text,text,text,uuid,text,jsonb,text,text);

-- ── 3. Telemetry writer (client-callable, marked non-authoritative) ─────────
CREATE OR REPLACE FUNCTION public.log_file_access_client_telemetry(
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
  IF p_workspace_id IS NOT NULL THEN
    SELECT organization_id INTO v_org FROM public.workspaces WHERE id = p_workspace_id;
  END IF;
  INSERT INTO public.file_access_audit
    (actor_id, organization_id, workspace_id, resource_id, bucket, action,
     authorization_outcome, purpose, correlation_id, details, origin)
  VALUES
    (v_actor, v_org, p_workspace_id, p_resource_id, p_bucket, p_action,
     p_authorization_outcome, left(p_purpose, 500), left(p_correlation_id, 200),
     p_details, 'client_telemetry')
  RETURNING id INTO v_event_id;
  RETURN v_event_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_file_access_client_telemetry(text,text,text,uuid,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_file_access_client_telemetry(text,text,text,uuid,text,jsonb,text,text) TO authenticated;

-- ── 4. Backend-only authoritative writer (service_role only) ────────────────
CREATE OR REPLACE FUNCTION public.log_file_access_backend(
  p_actor_id uuid,
  p_bucket text,
  p_action text,
  p_authorization_outcome text,
  p_workspace_id uuid DEFAULT NULL,
  p_resource_id text DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb,
  p_origin text DEFAULT 'server_verified'
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org uuid;
  v_event_id uuid;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Actor is required for backend audit writes';
  END IF;
  IF p_origin NOT IN ('server_verified') THEN
    RAISE EXCEPTION 'Backend writer records server_verified events only';
  END IF;
  IF p_action NOT IN ('upload','download_authorized','signed_url_issued','retrieval_observed',
                      'replace','delete','evidence_linked','evidence_unlinked','access_denied',
                      'privileged_access')
  OR p_authorization_outcome NOT IN ('allowed','denied') THEN
    RAISE EXCEPTION 'Invalid audit action or outcome';
  END IF;
  IF p_workspace_id IS NOT NULL THEN
    SELECT organization_id INTO v_org FROM public.workspaces WHERE id = p_workspace_id;
  END IF;
  INSERT INTO public.file_access_audit
    (actor_id, organization_id, workspace_id, resource_id, bucket, action,
     authorization_outcome, purpose, details, origin)
  VALUES
    (p_actor_id, v_org, p_workspace_id, p_resource_id, p_bucket, p_action,
     p_authorization_outcome, left(p_purpose, 500), p_details, 'server_verified')
  RETURNING id INTO v_event_id;
  RETURN v_event_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_file_access_backend(uuid,text,text,text,uuid,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_file_access_backend(uuid,text,text,text,uuid,text,jsonb,text) TO service_role;

-- ── 5. Reader unchanged (reads both origins, which are self-describing) ──────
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
