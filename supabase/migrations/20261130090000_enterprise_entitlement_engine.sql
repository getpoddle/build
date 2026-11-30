/*
# Phase 2B — Centralized Enterprise Entitlement Engine

1. Purpose
   Adds server-side enterprise entitlement resolution, contractual limit
   enforcement and organization-level usage metering on top of the existing
   enterprise commercial infrastructure (`enterprise_accounts`,
   `enterprise_contracts`, `enterprise_licences`, `enterprise_licence_action`,
   `enterprise_commercial_audit`). Legacy Stripe subscriptions, authorized
   trials, beta grants and complimentary grants are unchanged and remain a
   separate access source; this engine resolves ENTERPRISE entitlements only.

2. Entitlement model (deterministic precedence)
   - BASE licence: the organization's single active non-expansion licence
     (`paid_pilot` | `full` | `demonstration`), most recently updated wins.
   - EXPANSION licences: every active `expansion` licence for the same
     organization. Expansions SUPPLEMENT the base: each non-null limit is
     ADDED to the effective limit. With no base licence, expansions grant
     nothing (an expansion alone never grants enterprise access).
   - Effective status:
       * base active and inside its access window      -> 'active'
       * base active, `access_end` passed, but within the contract's
         `grace_period_days`                            -> 'grace'
       * otherwise (pending_activation, suspended, expired beyond grace,
         terminated, no licence)                        -> 'none'
   - Grace semantics: existing entitlements remain usable (read-only
     continuity, no data loss), but no NEW provisioning (no new workspaces,
     no new member invitations).
   - Capabilities: `governance_capabilities.enabled_capabilities` (jsonb
     array of capability names) is only enforced when explicitly configured.
     If no licence defines it, all governed capabilities are enabled. If any
     licence defines it, the effective set is the UNION across base +
     expansions (expansions may add, never remove).
   - AI session allowance (`ai_session_limit`) is a MONTHLY allowance
     (usage period = calendar month, UTC). NULL means unlimited.
   - Limits scope: `max_workspaces` counts workspaces linked to the
     organization (`workspaces.organization_id`). `authorized_users` counts
     organization members plus pending, unexpired invitations.

3. New Tables
   - `enterprise_ai_session_log`: one row per metered AI session,
     idempotency-keyed to prevent duplicate counting on retries.
   - `enterprise_entitlement_usage`: per organization + monthly period
     counters (ai_sessions_used), row-locked during consumption.
   - `enterprise_usage_alerts`: dedupe table for 70/85/100% alerts.

4. New Functions (all SECURITY DEFINER, pinned search_path)
   - `_enterprise_entitlement_core(p_organization_id)` — internal resolver
     (no authorization; callers must gate). Not executable by any role.
   - `resolve_organization_entitlement(p_organization_id)` — authorized
     resolver: organization owner/admin or platform admin. Single source of
     truth for effective entitlements, usage snapshot and violations.
   - `resolve_organization_entitlement_system(p_organization_id)` —
     service-role resolver for edge functions (gated by EXECUTE
     revocation from PUBLIC/anon/authenticated).
   - `enterprise_has_capability(p_organization_id, p_capability)` —
     service-role capability gate (default allow when unconfigured).
   - `enterprise_check_workspace_slot(p_organization_id)` — atomic
     max_workspaces check, advisory-locked per organization. Service role.
   - `enterprise_check_invite_seat(p_organization_id)` — atomic seat check
     (members + pending invitations), advisory-locked. Service role.
   - `enterprise_consume_ai_session(p_organization_id, p_workspace_id,
     p_user_id, p_idempotency_key)` — atomic, idempotent metering with
     limit enforcement and alert evaluation. Service role only.
   - `enterprise_evaluate_usage_alerts(p_organization_id, p_period_start)` —
     inserts notifications at 70/85/100% (deduped per period+threshold).
   - `get_organization_entitlement_summary(p_organization_id)` —
     customer-facing summary; org owner/admin only; no commercial values.
   - `list_enterprise_entitlements_admin()` — platform-admin dashboard view.

5. Modified Functions
   - `provision_org_member_invite` now enforces the seat limit (members +
     pending invitations vs authorized_users) and blocks new invitations
     during grace periods, with clear customer-facing errors.

6. Metered AI session definition
   One metered AI session = one workspace AI chat / War Room turn that
   reaches the AI providers, attributed to the workspace's organization.
   Consumption is recorded BEFORE tokens are spent so a customer who has
   exhausted the allowance can never run a billable model call; the
   idempotency key makes replayed requests count once (a client retry of a
   failed turn generates a fresh key, so an infrastructure failure between
   consumption and completion can over-count by one session — documented
   limitation, resolved in favour of never over-delivering). Sessions in
   workspaces without an organization remain governed by existing
   per-user daily quotas only (documented limitation: legacy personal
   usage is not metered enterprise-wide).

7. Security
   - RLS enabled, deny-by-default, on all three new tables (no policies for
     anon/authenticated; service role bypasses RLS; dashboards read through
     SECURITY DEFINER functions).
   - Enforcement is server-side; the frontend displays information only.
   - No Stripe calls, no invoices, no automatic licence activation.
   - Expiry/suspension/termination never deletes data; gating is read-time
     and reversible. No destructive operations.
*/

-- ── 1. Tables ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.enterprise_ai_session_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workspace_id uuid,
  user_id uuid,
  idempotency_key text NOT NULL,
  period_start date NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT enterprise_ai_session_log_idem UNIQUE (idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_easl_org_period ON public.enterprise_ai_session_log (organization_id, period_start);

CREATE TABLE IF NOT EXISTS public.enterprise_entitlement_usage (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  ai_sessions_used integer NOT NULL DEFAULT 0 CHECK (ai_sessions_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, period_start)
);

CREATE TABLE IF NOT EXISTS public.enterprise_usage_alerts (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  threshold integer NOT NULL CHECK (threshold IN (70, 85, 100)),
  notified_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, period_start, threshold)
);

ALTER TABLE public.enterprise_ai_session_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_entitlement_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_usage_alerts ENABLE ROW LEVEL SECURITY;

-- ── 2. Core resolver (internal; no authorization) ─────────────────────────

CREATE OR REPLACE FUNCTION public._enterprise_entitlement_core(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_base record;
  v_exp record;
  v_authorized_users integer;
  v_max_workspaces integer;
  v_max_departments integer;
  v_ai_session_limit integer;
  v_grace_days integer;
  v_effective_status text := 'none';
  v_in_grace boolean := false;
  v_caps_defined boolean := false;
  v_caps jsonb;
  v_caps_new jsonb;
  v_members integer;
  v_reserved integer;
  v_workspaces integer;
  v_period_start date := date_trunc('month', now() at time zone 'utc')::date;
  v_ai_used integer := 0;
  v_violations jsonb := '[]'::jsonb;
  v_licence_id uuid;
  v_licence_type text;
  v_access_start date;
  v_access_end date;
BEGIN
  IF p_organization_id IS NULL THEN
    RETURN jsonb_build_object('status', 'none', 'source', 'no_organization');
  END IF;

  SELECT l.id, l.licence_type, l.authorized_users, l.max_workspaces,
         l.max_departments, l.ai_session_limit, l.governance_capabilities,
         l.access_start, l.access_end,
         COALESCE(c.grace_period_days, 0) AS c_grace_days
  INTO v_base
  FROM public.enterprise_licences l
  LEFT JOIN public.enterprise_contracts c ON c.id = l.contract_id
  WHERE l.organization_id = p_organization_id
    AND l.licence_type IN ('paid_pilot','full','demonstration')
    AND l.status = 'active'
    AND (l.access_start IS NULL OR l.access_start <= CURRENT_DATE)
  ORDER BY l.updated_at DESC
  LIMIT 1;

  IF FOUND THEN
    v_licence_id := v_base.id;
    v_licence_type := v_base.licence_type;
    v_access_start := v_base.access_start;
    v_access_end := v_base.access_end;
    IF v_base.access_end IS NULL OR v_base.access_end >= CURRENT_DATE THEN
      v_effective_status := 'active';
    ELSIF v_base.c_grace_days > 0 AND (v_base.access_end + v_base.c_grace_days) >= CURRENT_DATE THEN
      v_effective_status := 'grace';
      v_in_grace := true;
    END IF;
  END IF;

  IF v_effective_status <> 'none' THEN
    v_authorized_users := v_base.authorized_users;
    v_max_workspaces := v_base.max_workspaces;
    v_max_departments := v_base.max_departments;
    v_ai_session_limit := v_base.ai_session_limit;
    IF v_base.governance_capabilities ? 'enabled_capabilities' THEN
      v_caps_defined := true;
      v_caps := v_base.governance_capabilities -> 'enabled_capabilities';
    END IF;

    FOR v_exp IN
      SELECT l.authorized_users, l.max_workspaces, l.max_departments,
             l.ai_session_limit, l.governance_capabilities
      FROM public.enterprise_licences l
      WHERE l.organization_id = p_organization_id
        AND l.licence_type = 'expansion'
        AND l.status = 'active'
        AND (l.access_start IS NULL OR l.access_start <= CURRENT_DATE)
        AND (l.access_end IS NULL OR l.access_end >= CURRENT_DATE)
    LOOP
      -- Expansions supplement the base: add each non-null limit.
      IF v_exp.authorized_users IS NOT NULL THEN
        v_authorized_users := COALESCE(v_authorized_users, 0) + v_exp.authorized_users;
      END IF;
      IF v_exp.max_workspaces IS NOT NULL THEN
        v_max_workspaces := COALESCE(v_max_workspaces, 0) + v_exp.max_workspaces;
      END IF;
      IF v_exp.max_departments IS NOT NULL THEN
        v_max_departments := COALESCE(v_max_departments, 0) + v_exp.max_departments;
      END IF;
      IF v_exp.ai_session_limit IS NOT NULL THEN
        v_ai_session_limit := COALESCE(v_ai_session_limit, 0) + v_exp.ai_session_limit;
      END IF;
      -- Capabilities union: expansions add, never remove.
      IF v_exp.governance_capabilities ? 'enabled_capabilities' THEN
        v_caps_defined := true;
        v_caps_new := (
          SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb)
          FROM (
            SELECT jsonb_array_elements(COALESCE(v_caps, '[]'::jsonb)) AS x
            UNION
            SELECT jsonb_array_elements(v_exp.governance_capabilities -> 'enabled_capabilities') AS x
          ) u
        );
        v_caps := v_caps_new;
      END IF;
    END LOOP;
  END IF;

  SELECT count(*) INTO v_members FROM public.organization_members m WHERE m.organization_id = p_organization_id;
  SELECT count(*) INTO v_reserved FROM public.organization_invites oi
    WHERE oi.organization_id = p_organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now();
  SELECT count(*) INTO v_workspaces FROM public.workspaces w WHERE w.organization_id = p_organization_id;
  SELECT u.ai_sessions_used INTO v_ai_used
  FROM public.enterprise_entitlement_usage u
  WHERE u.organization_id = p_organization_id AND u.period_start = v_period_start;
  v_ai_used := COALESCE(v_ai_used, 0);

  IF v_authorized_users IS NOT NULL AND (v_members + v_reserved) > v_authorized_users THEN
    v_violations := v_violations || jsonb_build_array(jsonb_build_object(
      'limit', 'authorized_users', 'used', v_members + v_reserved, 'limit_value', v_authorized_users));
  END IF;
  IF v_max_workspaces IS NOT NULL AND v_workspaces > v_max_workspaces THEN
    v_violations := v_violations || jsonb_build_array(jsonb_build_object(
      'limit', 'max_workspaces', 'used', v_workspaces, 'limit_value', v_max_workspaces));
  END IF;
  IF v_ai_session_limit IS NOT NULL AND v_ai_used > v_ai_session_limit THEN
    v_violations := v_violations || jsonb_build_array(jsonb_build_object(
      'limit', 'ai_session_limit', 'used', v_ai_used, 'limit_value', v_ai_session_limit));
  END IF;

  RETURN jsonb_build_object(
    'status', v_effective_status,
    'in_grace', v_in_grace,
    'source', CASE WHEN v_effective_status = 'none' THEN 'no_active_licence' ELSE 'enterprise_licence' END,
    'licence_id', v_licence_id,
    'licence_type', v_licence_type,
    'authorized_users', v_authorized_users,
    'max_workspaces', v_max_workspaces,
    'max_departments', v_max_departments,
    'ai_session_limit', v_ai_session_limit,
    'capabilities', CASE WHEN v_caps_defined THEN COALESCE(v_caps, '[]'::jsonb) ELSE NULL END,
    'access_start', v_access_start,
    'access_end', v_access_end,
    'grace_period_days', COALESCE(v_base.c_grace_days, 0),
    'usage', jsonb_build_object(
      'period_start', v_period_start,
      'current_users', v_members,
      'reserved_seats', v_reserved,
      'current_workspaces', v_workspaces,
      'ai_sessions_used', v_ai_used
    ),
    'violations', v_violations
  );
END;
$$;

-- ── 3. Authorized resolvers ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.resolve_organization_entitlement(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
BEGIN
  IF p_organization_id IS NULL THEN
    RETURN jsonb_build_object('status', 'none', 'source', 'no_organization');
  END IF;
  SELECT public.get_organization_role(p_organization_id, v_uid) INTO v_role;
  IF NOT (
    v_role IN ('owner','admin')
    OR EXISTS (SELECT 1 FROM public.admins WHERE admins.id = v_uid)
  ) THEN
    RETURN jsonb_build_object('error', 'not_authorized');
  END IF;
  RETURN public._enterprise_entitlement_core(p_organization_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_organization_entitlement_system(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN public._enterprise_entitlement_core(p_organization_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.enterprise_has_capability(p_organization_id uuid, p_capability text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent jsonb;
  v_caps jsonb;
BEGIN
  v_ent := public._enterprise_entitlement_core(p_organization_id);
  IF v_ent ->> 'status' NOT IN ('active','grace') THEN
    RETURN false;
  END IF;
  v_caps := v_ent -> 'capabilities';
  IF v_caps IS NULL THEN
    RETURN true;  -- not contractually configured: default allow
  END IF;
  RETURN v_caps ? p_capability;
END;
$$;

-- ── 4. Atomic enforcement guards (service role) ───────────────────────────

CREATE OR REPLACE FUNCTION public.enterprise_check_workspace_slot(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent jsonb;
  v_max integer;
  v_current integer;
BEGIN
  v_ent := public._enterprise_entitlement_core(p_organization_id);
  IF v_ent ->> 'status' NOT IN ('active','grace') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'no_active_licence');
  END IF;
  IF (v_ent ->> 'in_grace')::boolean THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'grace_period_no_new_provisioning');
  END IF;
  v_max := (v_ent ->> 'max_workspaces')::integer;
  IF v_max IS NOT NULL THEN
    -- Serialize per-organization to prevent concurrent-request bypass.
    PERFORM pg_advisory_xact_lock(hashtext('ent_ws_' || p_organization_id::text));
    SELECT count(*) INTO v_current FROM public.workspaces w WHERE w.organization_id = p_organization_id;
    IF v_current >= v_max THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'workspace_limit_reached', 'used', v_current, 'limit_value', v_max);
    END IF;
  END IF;
  RETURN jsonb_build_object('allowed', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.enterprise_check_invite_seat(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent jsonb;
  v_max integer;
  v_used integer;
BEGIN
  v_ent := public._enterprise_entitlement_core(p_organization_id);
  IF v_ent ->> 'status' NOT IN ('active','grace') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'no_active_licence');
  END IF;
  IF (v_ent ->> 'in_grace')::boolean THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'grace_period_no_new_provisioning');
  END IF;
  v_max := (v_ent ->> 'authorized_users')::integer;
  IF v_max IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || p_organization_id::text));
    SELECT count(*) INTO v_used
    FROM (
      SELECT 1 FROM public.organization_members m WHERE m.organization_id = p_organization_id
      UNION ALL
      SELECT 1 FROM public.organization_invites oi
        WHERE oi.organization_id = p_organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now()
    ) seats;
    IF v_used >= v_max THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'seat_limit_reached', 'used', v_used, 'limit_value', v_max);
    END IF;
  END IF;
  RETURN jsonb_build_object('allowed', true);
END;
$$;

-- ── 5. AI session metering (atomic, idempotent) ───────────────────────────

CREATE OR REPLACE FUNCTION public.enterprise_consume_ai_session(
  p_organization_id uuid,
  p_workspace_id uuid,
  p_user_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent jsonb;
  v_limit integer;
  v_period date := date_trunc('month', now() at time zone 'utc')::date;
  v_used integer;
  v_already boolean := false;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'missing_idempotency_key');
  END IF;

  -- Replay protection: an existing log row means this response was already
  -- metered (retry) — return the recorded state without consuming again.
  IF EXISTS (SELECT 1 FROM public.enterprise_ai_session_log s
             WHERE s.idempotency_key = p_idempotency_key) THEN
    v_already := true;
  END IF;

  v_ent := public._enterprise_entitlement_core(p_organization_id);
  IF v_ent ->> 'status' NOT IN ('active','grace') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'no_active_licence');
  END IF;
  v_limit := (v_ent ->> 'ai_session_limit')::integer;

  IF NOT v_already THEN
    INSERT INTO public.enterprise_entitlement_usage (organization_id, period_start, ai_sessions_used)
    VALUES (p_organization_id, v_period, 0)
    ON CONFLICT (organization_id, period_start) DO NOTHING;

    SELECT u.ai_sessions_used INTO v_used
    FROM public.enterprise_entitlement_usage u
    WHERE u.organization_id = p_organization_id AND u.period_start = v_period
    FOR UPDATE;

    IF v_limit IS NOT NULL AND v_used >= v_limit THEN
      PERFORM public.enterprise_evaluate_usage_alerts(p_organization_id, v_period);
      RETURN jsonb_build_object('allowed', false, 'reason', 'ai_session_limit_reached', 'used', v_used, 'limit_value', v_limit);
    END IF;

    UPDATE public.enterprise_entitlement_usage
    SET ai_sessions_used = ai_sessions_used + 1, updated_at = now()
    WHERE organization_id = p_organization_id AND period_start = v_period
    RETURNING ai_sessions_used INTO v_used;

    INSERT INTO public.enterprise_ai_session_log
      (organization_id, workspace_id, user_id, idempotency_key, period_start)
    VALUES (p_organization_id, p_workspace_id, p_user_id, p_idempotency_key, v_period);

    PERFORM public.enterprise_evaluate_usage_alerts(p_organization_id, v_period);
  ELSE
    SELECT u.ai_sessions_used INTO v_used
    FROM public.enterprise_entitlement_usage u
    WHERE u.organization_id = p_organization_id AND u.period_start = v_period;
    v_used := COALESCE(v_used, 0);
  END IF;

  RETURN jsonb_build_object('allowed', true, 'used', v_used, 'limit_value', v_limit);
END;
$$;

-- ── 6. Usage alerts (70 / 85 / 100 percent, deduped) ──────────────────────

CREATE OR REPLACE FUNCTION public.enterprise_evaluate_usage_alerts(
  p_organization_id uuid,
  p_period_start date
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent jsonb;
  v_used integer;
  v_limit integer;
  v_threshold integer;
  v_pct integer;
  v_org_name text;
  v_admin uuid;
BEGIN
  v_ent := public._enterprise_entitlement_core(p_organization_id);
  v_limit := (v_ent ->> 'ai_session_limit')::integer;
  IF v_limit IS NULL OR v_limit <= 0 THEN RETURN; END IF;

  v_used := COALESCE((v_ent -> 'usage' ->> 'ai_sessions_used')::integer, 0);
  v_pct := (v_used * 100) / v_limit;
  IF v_pct < 70 THEN RETURN; END IF;
  v_threshold := CASE WHEN v_pct >= 100 THEN 100 WHEN v_pct >= 85 THEN 85 ELSE 70 END;

  -- One notification per period per threshold (higher thresholds fire once
  -- each; a re-check at the same threshold is a no-op).
  INSERT INTO public.enterprise_usage_alerts (organization_id, period_start, threshold)
  VALUES (p_organization_id, p_period_start, v_threshold)
  ON CONFLICT (organization_id, period_start, threshold) DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT o.name INTO v_org_name FROM public.organizations o WHERE o.id = p_organization_id;

  FOR v_admin IN
    SELECT user_id FROM public.organization_members
    WHERE organization_id = p_organization_id AND role IN ('owner','admin')
  LOOP
    BEGIN
      INSERT INTO public.notifications (user_id, type, title, content, related_id, related_type)
      VALUES (
        v_admin,
        'enterprise_usage_alert',
        CASE v_threshold WHEN 100 THEN 'AI allowance reached' ELSE 'AI allowance ' || v_threshold || '% used' END,
        'Your organization ' || COALESCE(v_org_name, '') || ' has used ' || v_used ||
        ' of ' || v_limit || ' included AI sessions for this period. Contact Enterprise Sales to review your allowance.',
        p_organization_id,
        'organization'
      );
    EXCEPTION WHEN OTHERS THEN
      -- Alerting must never break session metering.
      NULL;
    END;
  END LOOP;

  FOR v_admin IN SELECT id FROM public.admins
  LOOP
    BEGIN
      INSERT INTO public.notifications (user_id, type, title, content, related_id, related_type)
      VALUES (
        v_admin,
        'enterprise_usage_alert',
        'Enterprise usage ' || v_threshold || '%: ' || COALESCE(v_org_name, p_organization_id::text),
        'AI session allowance at ' || v_pct || '% (' || v_used || '/' || v_limit || ') for period starting ' || p_period_start::text || '.',
        p_organization_id,
        'organization'
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END;
$$;

-- ── 7. Customer-facing summary (org owner/admin only) ─────────────────────

CREATE OR REPLACE FUNCTION public.get_organization_entitlement_summary(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent jsonb;
BEGIN
  v_ent := public.resolve_organization_entitlement(p_organization_id);
  IF v_ent ? 'error' THEN
    RETURN v_ent;
  END IF;
  IF v_ent ->> 'status' = 'none' THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  -- Customer-facing: no prices, contract values, notes or sales data.
  RETURN jsonb_build_object(
    'status', v_ent -> 'status',
    'in_grace', v_ent -> 'in_grace',
    'licence_type', v_ent -> 'licence_type',
    'support_level', v_ent -> 'support_level',
    'access_start', v_ent -> 'access_start',
    'access_end', v_ent -> 'access_end',
    'grace_period_days', v_ent -> 'grace_period_days',
    'authorized_users', v_ent -> 'authorized_users',
    'max_workspaces', v_ent -> 'max_workspaces',
    'ai_session_limit', v_ent -> 'ai_session_limit',
    'capabilities', v_ent -> 'capabilities',
    'usage', v_ent -> 'usage',
    'violations', v_ent -> 'violations'
  );
END;
$$;

-- ── 8. Platform-admin dashboard listing ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.list_enterprise_entitlements_admin()
RETURNS TABLE(
  ex_organization_id uuid,
  ex_organization_name text,
  ex_account_name text,
  ex_entitlement jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admins WHERE admins.id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Not authorized: platform administrator access required';
  END IF;

  RETURN QUERY
  SELECT o.id, o.name, a.legal_company_name, public._enterprise_entitlement_core(o.id)
  FROM public.organizations o
  LEFT JOIN public.enterprise_accounts a ON a.organization_id = o.id
  WHERE EXISTS (SELECT 1 FROM public.enterprise_licences l WHERE l.organization_id = o.id)
  ORDER BY o.name;
END;
$$;

-- ── 9. Seat-limited invitations ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.provision_org_member_invite(
  p_organization_id uuid,
  p_email text,
  p_role text DEFAULT 'member'
)
RETURNS TABLE(ou_id uuid, ou_token uuid, ou_email text, ou_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_invite_id uuid;
  v_token uuid;
  v_email_lower text;
  v_is_platform_admin boolean;
  v_ent jsonb;
  v_seat_max integer;
  v_seat_used integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF p_role NOT IN ('member', 'admin') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  IF p_email IS NULL OR trim(p_email) = '' OR p_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'A valid email address is required';
  END IF;

  v_email_lower := lower(trim(p_email));

  SELECT EXISTS (SELECT 1 FROM admins WHERE admins.id = v_uid) INTO v_is_platform_admin;

  -- Caller must be a platform admin or an active owner/admin of this organization.
  IF v_is_platform_admin THEN
    v_role := 'admin';
  ELSE
    SELECT m.role INTO v_role
    FROM organization_members AS m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = v_uid
      AND m.role IN ('owner', 'admin')
    LIMIT 1;

    IF v_role IS NULL THEN
      RAISE EXCEPTION 'Only organization owners and admins can invite members';
    END IF;
  END IF;

  -- Existing members cannot be re-invited.
  IF EXISTS (
    SELECT 1
    FROM organization_members AS m
    JOIN profiles AS pr ON pr.id = m.user_id
    WHERE m.organization_id = p_organization_id
      AND lower(pr.email) = v_email_lower
  ) THEN
    RAISE EXCEPTION 'This person is already a member of the organization';
  END IF;

  -- Enterprise seat limit: members + pending invitations must stay within
  -- the licensed capacity. Skipped for organizations without a licence.
  v_ent := public._enterprise_entitlement_core(p_organization_id);
  IF (v_ent ->> 'in_grace')::boolean THEN
    RAISE EXCEPTION 'New member invitations are paused during the licence grace period. Contact Enterprise Sales to renew.';
  END IF;
  v_seat_max := (v_ent ->> 'authorized_users')::integer;
  IF v_seat_max IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('ent_seat_' || p_organization_id::text));
    SELECT count(*) INTO v_seat_used
    FROM (
      SELECT 1 FROM organization_members m WHERE m.organization_id = p_organization_id
      UNION ALL
      SELECT 1 FROM organization_invites oi
        WHERE oi.organization_id = p_organization_id AND oi.accepted_at IS NULL AND oi.expires_at > now()
    ) seats;
    IF v_seat_used >= v_seat_max THEN
      RAISE EXCEPTION 'The organization has reached its licensed capacity of % users. Contact Enterprise Sales to add seats.', v_seat_max;
    END IF;
  END IF;

  -- Single live invite per email per organization: expire prior pending ones.
  UPDATE organization_invites AS oi
  SET expires_at = now()
  WHERE oi.organization_id = p_organization_id
    AND lower(oi.invited_email) = v_email_lower
    AND oi.accepted_at IS NULL
    AND oi.expires_at > now();

  INSERT INTO organization_invites (organization_id, invited_email, token, invited_by, role, expires_at)
  VALUES (p_organization_id, v_email_lower, gen_random_uuid(), v_uid, p_role, now() + interval '7 days')
  RETURNING organization_invites.id, organization_invites.token INTO v_invite_id, v_token;

  RETURN QUERY
  SELECT inv.id, inv.token, inv.invited_email, inv.expires_at
  FROM organization_invites AS inv WHERE inv.id = v_invite_id;
END;
$function$;

-- ── 10. Privileges ────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public._enterprise_entitlement_core(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.resolve_organization_entitlement_system(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_has_capability(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_check_workspace_slot(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_check_invite_seat(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_consume_ai_session(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_evaluate_usage_alerts(uuid, date) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.resolve_organization_entitlement_system(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_has_capability(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_check_workspace_slot(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_check_invite_seat(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_consume_ai_session(uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_organization_entitlement(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_organization_entitlement_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_enterprise_entitlements_admin() TO authenticated;
