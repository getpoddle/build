/*
# Reconcile workspaces guard functions and provenance columns (Phase 1, task 1)

## 1. Why this migration exists
Continues the Phase 1 schema-drift reconciliation. The following exist in the
live database with no tracked migration; on a fresh rebuild they would be
missing and `create_external_decision_atomic` would fail:

- `workspaces.organization_id` (uuid, nullable, FK -> organizations ON DELETE
  SET NULL) and the FK constraint.
- Four external provenance columns: `decision_source_system`,
  `decision_external_reference`, `decision_model_version` (text, nullable)
  and `decision_original_at` (timestamptz, nullable). The tracked migration
  20261125120000 already added `decision_origin`/`decision_origin_model`.
- `guard_workspace_organization()` — INVOKER trigger function enforcing that
  workspace organization affiliation is set only by the workspace owner (who
  must be an organization member) and can never be changed afterwards.
- `guard_external_provenance()` — INVOKER trigger function making the four
  provenance columns immutable after insert.
- `create_external_decision_atomic(...)` — the service-role-only RPC used by
  the registration edge function to create external/AI decisions with full
  provenance in one atomic call.
- `set_workspace_organization(...)` — SECURITY DEFINER RPC letting workspace
  owners/admins link or unlink their workspace to an organization they belong
  to, granting org owner/admins workspace admin access on link. (This one is
  also untracked — a grant-only reference exists in the October security
  migrations, so its body must be captured too.)

## 2. Modified tables
- `workspaces`: conditionally adds organization_id and the four provenance
  columns (no-ops on live). No data is changed; existing rows keep NULL.

## 3. Security
- `guard_workspace_organization` and `guard_external_provenance` remain
  INVOKER triggers with EXECUTE revoked from PUBLIC/anon/authenticated
  (trigger functions do not need direct EXECUTE; revocation matches live).
- `create_external_decision_atomic` remains invoker-rights by design: it
  rejects any caller except `service_role` and is granted only to
  service_role.
- `set_workspace_organization` remains SECURITY DEFINER with EXECUTE for
  authenticated (+ service_role), revoked from PUBLIC/anon.
- No policies are added or weakened; no grants are added beyond the live
  posture.

## 4. Important notes
1. Idempotent: conditional column adds, DROP TRIGGER IF EXISTS before create,
   CREATE OR REPLACE keeps signatures stable. Safe to re-run and on fresh DBs.
2. No data is modified; nothing is dropped or recreated.
*/

-- ── 1. Missing workspaces columns (no-ops on live) ────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.workspaces'::regclass AND attname = 'organization_id' AND attnum > 0
  ) THEN
    ALTER TABLE public.workspaces ADD COLUMN organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.workspaces'::regclass AND attname = 'decision_source_system' AND attnum > 0
  ) THEN
    ALTER TABLE public.workspaces ADD COLUMN decision_source_system text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.workspaces'::regclass AND attname = 'decision_external_reference' AND attnum > 0
  ) THEN
    ALTER TABLE public.workspaces ADD COLUMN decision_external_reference text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.workspaces'::regclass AND attname = 'decision_model_version' AND attnum > 0
  ) THEN
    ALTER TABLE public.workspaces ADD COLUMN decision_model_version text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.workspaces'::regclass AND attname = 'decision_original_at' AND attnum > 0
  ) THEN
    ALTER TABLE public.workspaces ADD COLUMN decision_original_at timestamptz;
  END IF;
END $$;

-- ── 2. Guard: organization affiliation (live definition) ──────────────────

CREATE OR REPLACE FUNCTION public.guard_workspace_organization()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
            RAISE EXCEPTION
                'Organization affiliation changes require an authorized transfer workflow'
                USING ERRCODE = '42501';
        END IF;

        RETURN NEW;
    END IF;

    IF NEW.organization_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF current_user = 'service_role' THEN
        v_actor := NEW.owner_id;
    ELSE
        v_actor := auth.uid();
    END IF;

    IF v_actor IS NULL
       OR NEW.owner_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION 'Unauthorized organization registration'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_organization_role(
        NEW.organization_id,
        v_actor
    );

    IF v_role IS NULL
       OR v_role NOT IN ('owner', 'admin', 'member') THEN
        RAISE EXCEPTION 'Organization membership is required'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_workspace_organization ON public.workspaces;
CREATE TRIGGER guard_workspace_organization
BEFORE INSERT OR UPDATE ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION guard_workspace_organization();

-- ── 3. Guard: provenance immutability (live definition) ───────────────────

CREATE OR REPLACE FUNCTION public.guard_external_provenance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF TG_OP='UPDATE' THEN
 IF (NEW.decision_source_system,NEW.decision_external_reference,NEW.decision_model_version,NEW.decision_original_at) IS DISTINCT FROM (OLD.decision_source_system,OLD.decision_external_reference,OLD.decision_model_version,OLD.decision_original_at) THEN RAISE EXCEPTION 'Original provenance is immutable'; END IF;
 END IF;
 RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS guard_external_provenance ON public.workspaces;
CREATE TRIGGER guard_external_provenance
BEFORE UPDATE ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION guard_external_provenance();

REVOKE ALL ON FUNCTION public.guard_workspace_organization() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_external_provenance() FROM PUBLIC, anon, authenticated;

-- ── 4. External decision registration RPC (live definition) ───────────────

CREATE OR REPLACE FUNCTION public.create_external_decision_atomic(p_actor uuid, p_details jsonb, p_paid boolean, p_expiry timestamp with time zone, p_plan text)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    w public.workspaces%ROWTYPE;
    v public.workspaces%ROWTYPE;
    v_count integer;
    v_organization_id uuid;
    v_organization_role text;
BEGIN
    IF current_user <> 'service_role'
       OR p_actor IS NULL
       OR p_paid IS NULL
       OR p_plan IS NULL
       OR p_plan NOT IN ('team', 'business')
    THEN
        RAISE EXCEPTION 'Unauthorized registration'
            USING ERRCODE = '42501';
    END IF;

    IF coalesce(p_details->>'decision_origin', '')
       NOT IN (
           'openai',
           'anthropic',
           'google',
           'microsoft',
           'internal_ai',
           'human',
           'other'
       )
       OR char_length(
           coalesce(btrim(p_details->>'name'), '')
       ) NOT BETWEEN 1 AND 200
       OR char_length(
           coalesce(btrim(p_details->>'description'), '')
       ) NOT BETWEEN 1 AND 20000
    THEN
        RAISE EXCEPTION 'Invalid decision';
    END IF;

    -- Validate organization affiliation.

    v_organization_id :=
        nullif(
            btrim(p_details->>'organization_id'),
            ''
        )::uuid;

    IF v_organization_id IS NOT NULL THEN

        SELECT role
        INTO v_organization_role
        FROM public.organization_members
        WHERE organization_id = v_organization_id
          AND user_id = p_actor
        FOR SHARE;

        IF v_organization_role IS NULL
           OR v_organization_role NOT IN (
               'owner', 'admin', 'member'
           )
        THEN
            RAISE EXCEPTION
                'Organization membership is required'
                USING ERRCODE = '42501';
        END IF;

    END IF;

    -- Preserve existing trial limits.

    IF NOT p_paid THEN
        SELECT coalesce(trial_workspace_count, 0)
        INTO v_count
        FROM public.profiles
        WHERE id = p_actor
        FOR UPDATE;

        IF NOT FOUND OR v_count >= 3 THEN
            RAISE EXCEPTION 'Trial workspace limit reached';
        END IF;
    END IF;

    v := jsonb_populate_record(
        NULL::public.workspaces,
        jsonb_build_object(
            'plan', p_plan,
            'subscription_status',
                CASE WHEN p_paid
                    THEN 'active'
                    ELSE 'trialing'
                END,
            'workspace_type', 'encrypted',
            'domain',
                coalesce(p_details->>'domain', 'general')
        )
    );

    -- Create the decision and its organization affiliation.

    INSERT INTO public.workspaces (
        name,
        description,
        domain,
        owner_id,
        organization_id,
        plan,
        seats,
        workspace_type,
        is_encrypted,
        is_public,
        subscription_status,
        trial_workspace_expires_at,
        decision_origin,
        decision_origin_model,
        decision_source_system,
        decision_external_reference,
        decision_model_version,
        decision_original_at
    )
    VALUES (
        btrim(p_details->>'name'),
        btrim(p_details->>'description'),
        v.domain,
        p_actor,
        v_organization_id,
        v.plan,
        CASE WHEN p_plan = 'business'
            THEN 100 ELSE 10 END,
        v.workspace_type,
        true,
        false,
        v.subscription_status,
        p_expiry,
        p_details->>'decision_origin',
        nullif(btrim(p_details->>'decision_origin_model'), ''),
        nullif(btrim(p_details->>'decision_source_system'), ''),
        nullif(btrim(p_details->>'decision_external_reference'), ''),
        nullif(btrim(p_details->>'decision_model_version'), ''),
        nullif(p_details->>'decision_original_at', '')::timestamptz
    )
    RETURNING * INTO w;

    -- Assign workspace ownership.

    INSERT INTO public.workspace_members (
        workspace_id,
        user_id,
        role
    )
    VALUES (
        w.id,
        p_actor,
        'owner'
    );

    -- Record decision provenance and organization affiliation.

    INSERT INTO public.decision_events (
        workspace_id,
        event_type,
        actor_type,
        actor_id,
        payload
    )
    VALUES (
        w.id,
        'decision_created',
        'user',
        p_actor::text,
        jsonb_build_object(
            'question', w.name,
            'description', w.description,
            'domain', w.domain,
            'created_by', p_actor,
            'organization_id', w.organization_id,
            'organization_role', v_organization_role,
            'decision_scope',
                CASE
                    WHEN w.organization_id IS NULL
                    THEN 'private'
                    ELSE 'organization'
                END,
            'decision_origin', w.decision_origin,
            'decision_origin_model', w.decision_origin_model,
            'decision_source_system', w.decision_source_system,
            'decision_external_reference', w.decision_external_reference,
            'decision_model_version', w.decision_model_version,
            'decision_original_at', w.decision_original_at,
            'attribution', 'self_reported'
        )
    );

    IF NOT p_paid THEN
        UPDATE public.profiles
        SET trial_workspace_count = v_count + 1
        WHERE id = p_actor;
    END IF;

    RETURN to_jsonb(w);

END;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_external_decision_atomic(uuid, jsonb, boolean, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_external_decision_atomic(uuid, jsonb, boolean, timestamptz, text) TO service_role;

-- ── 5. Workspace organization link RPC (live definition) ──────────────────

CREATE OR REPLACE FUNCTION public.set_workspace_organization(p_workspace_id uuid, p_organization_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_workspace_owner boolean;
  v_org_admin record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = v_uid
      AND wm.role IN ('owner', 'admin')
  ) INTO v_workspace_owner;

  IF NOT v_workspace_owner THEN
    RAISE EXCEPTION 'Only workspace owners or admins can change its organization';
  END IF;

  IF p_organization_id IS NOT NULL AND get_organization_role(p_organization_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'You are not a member of that organization';
  END IF;

  UPDATE workspaces
  SET organization_id = p_organization_id
  WHERE id = p_workspace_id;

  -- When linking (not unlinking), give every owner/admin of the organization
  -- real access to this workspace, not just visibility in the org overview.
  IF p_organization_id IS NOT NULL THEN
    FOR v_org_admin IN
      SELECT user_id FROM organization_members
      WHERE organization_id = p_organization_id
        AND role IN ('owner', 'admin')
    LOOP
      INSERT INTO workspace_members (workspace_id, user_id, role)
      VALUES (p_workspace_id, v_org_admin.user_id, 'admin')
      ON CONFLICT (workspace_id, user_id) DO NOTHING;
    END LOOP;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.set_workspace_organization(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_workspace_organization(uuid, uuid) TO authenticated, service_role;
