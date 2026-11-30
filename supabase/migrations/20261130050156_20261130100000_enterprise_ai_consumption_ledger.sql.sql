/*
# Phase 2B.1 — Enterprise AI Consumption Ledger, Reservations and Reconciliation

1. Purpose
   Extends the Phase 2B entitlement engine (already applied) with the
   server-side mechanism that authorizes, meters and reconciles every
   AI-powered operation that can produce a billable provider call.
   Builds on `_enterprise_entitlement_core`, `enterprise_entitlement_usage`
   and `enterprise_evaluate_usage_alerts` — nothing is rebuilt or duplicated.

2. Notification types (fix)
   The `notifications.type` CHECK constraint did not accept
   `enterprise_usage_alert` (inserted by the Phase 2B alerting function,
   currently swallowed by its EXCEPTION handler). This migration replaces the
   CHECK to accept both `enterprise_usage_alert` and the new
   `enterprise_infrastructure_alert`. All previously accepted types remain
   accepted; no data changes.

3. New Tables
   - `enterprise_ai_consumption`: one row per authorized AI operation —
     the reservation record that becomes the consumption ledger.
     * reservation_key (unique): caller-supplied idempotency key; retries
       of the same logical operation map to one row.
     * request_id: server-generated correlation id returned to the caller.
     * organization_id / workspace_id / user_id / session_id: attribution.
     * operation_type: e.g. 'war_room_chat', 'live_deliberation',
       'quick_analysis', 'voice_transcription'.
     * provider / model / input_tokens / output_tokens: model call facts,
       filled at finalization.
     * estimated_cost_usd numeric(12,6): estimated provider cost, computed
       server-side only. CONFIDENTIAL: never exposed to customer users
       through any customer-facing function.
     * outcome: 'reserved' (in flight), 'finalized' (provider work
       completed and tokens recorded), 'released' (never reached the
       provider; allowance returned), 'failed_pre_cost' (failed before the
       provider call; allowance returned), 'failed_post_cost' (failed after
       the provider call; allowance NOT returned — the provider resource
       was genuinely consumed).
   - `enterprise_infrastructure_failure_log`: record of authorization or
     infrastructure failures for billable operations, with a timestamp used
     to deduplicate platform-admin alerts (max one alert per organization,
     operation and hour).

4. New Functions (all SECURITY DEFINER, pinned search_path, service-role
   EXECUTE only except the two read summaries)
   - `enterprise_reserve_ai_session(p_organization_id, p_workspace_id,
     p_user_id, p_operation_type, p_idempotency_key)` — atomic,
     idempotent reservation: verifies licence status and the monthly AI
     allowance (row-locked, advisory-locked per organization), inserts the
     reservation row, increments `enterprise_entitlement_usage`, evaluates
     usage alerts. Replays with the same key return the recorded decision
     without double consumption. This replaces pre-spend consumption via
     `enterprise_consume_ai_session`, which remains for compatibility but
     is no longer called by edge functions.
   - `enterprise_finalize_ai_consumption(p_reservation_id, p_provider,
     p_model, p_input_tokens, p_output_tokens, p_session_id,
     p_estimated_cost_usd)` — records the completed provider call facts and
     marks the reservation 'finalized'. No-op if the reservation is not in
     'reserved' state (already finalized/reconciled).
   - `enterprise_reconcile_ai_consumption(p_reservation_id, p_outcome)` —
     reconciles a reservation that never finalized. 'released' or
     'failed_pre_cost' returns the allowance (decrements the monthly
     counter, never below zero); 'failed_post_cost' keeps the allowance
     consumed because the provider resource was genuinely used. Rejected
     for any other outcome value.
   - `enterprise_record_infrastructure_failure(p_organization_id,
     p_operation_type, p_detail)` — records an authorization/infrastructure
     failure for a billable operation and notifies platform admins
     (deduplicated: at most one notification per organization+operation per
     hour). Never throws to the caller of the billable operation.
   - `get_enterprise_ai_consumption_admin(p_period_start)` — platform-admin
     usage intelligence: consumption by operation, by model, by workspace;
     outcome distribution; failure and reconciliation counts; estimated
     provider cost (confidential). Raises for non-platform-admins.
   - `get_organization_ai_usage_summary(p_organization_id)` — customer-facing
     usage summary for organization owners/admins: per-operation counts,
     monthly allowance usage and outcome counts, WITHOUT any provider cost
     or commercial information.

5. Concurrency and reconciliation semantics
   - Reservations serialize on `pg_advisory_xact_lock` per organization and
     `SELECT ... FOR UPDATE` on the monthly usage row; concurrent requests
     cannot exceed the allowance.
   - The UNIQUE `reservation_key` makes duplicate client requests consume
     once: a replay returns the original reservation instead of a second.
   - A reservation that never reaches a final state is recovered by calling
     `enterprise_reconcile_ai_consumption`; if the provider call verifiably
     started (any bytes sent) the caller must reconcile with
     'failed_post_cost' so genuinely consumed resources are never released.
   - No automatic conversion of consumption into customer charges: the
     ledger is informational for entitlement enforcement only. No Stripe
     calls, no invoices, no overage billing.

6. Security
   - RLS enabled, deny-by-default (no anon/authenticated policies) on both
     new tables; dashboards read through SECURITY DEFINER functions.
   - `estimated_cost_usd` is exposed ONLY through
     `get_enterprise_ai_consumption_admin` (platform admins).
   - Enforcement is server-side; the frontend displays information only.
   - Existing functions, RLS and policies are unchanged except the
     notifications type CHECK listed in section 2.
*/

-- ── 1. Notification types ─────────────────────────────────────────────────

ALTER TABLE public.notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
CHECK ((type = ANY (ARRAY[
  'message'::text, 'reaction'::text, 'comment'::text, 'pod_invite'::text,
  'follow'::text, 'mention'::text, 'referral'::text, 'forecast_resolved'::text,
  'workspace_invite_accepted'::text, 'workspace_team_message'::text,
  'workspace_ai_activity'::text, 'workspace_team_mention'::text,
  'account_deletion_requested'::text, 'account_restored'::text,
  'approval_requested'::text, 'approval_resubmitted'::text,
  'approval_approved'::text, 'approval_rejected'::text,
  'approval_changes_requested'::text,
  'enterprise_usage_alert'::text, 'enterprise_infrastructure_alert'::text
])));

-- ── 2. Tables ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.enterprise_ai_consumption (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_key text NOT NULL,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  workspace_id uuid,
  user_id uuid,
  session_id text,
  request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  operation_type text NOT NULL,
  provider text,
  model text,
  input_tokens integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
  estimated_cost_usd numeric(12,6) CHECK (estimated_cost_usd IS NULL OR estimated_cost_usd >= 0),
  outcome text NOT NULL DEFAULT 'reserved'
    CHECK (outcome IN ('reserved','finalized','released','failed_pre_cost','failed_post_cost')),
  period_start date NOT NULL DEFAULT (date_trunc('month', now() at time zone 'utc'))::date,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  CONSTRAINT enterprise_ai_consumption_key_unique UNIQUE (reservation_key)
);
CREATE INDEX IF NOT EXISTS idx_eac_org_period ON public.enterprise_ai_consumption (organization_id, period_start);
CREATE INDEX IF NOT EXISTS idx_eac_ws ON public.enterprise_ai_consumption (workspace_id);

CREATE TABLE IF NOT EXISTS public.enterprise_infrastructure_failure_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  operation_type text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_eifl_org_op ON public.enterprise_infrastructure_failure_log (organization_id, operation_type, created_at);

ALTER TABLE public.enterprise_ai_consumption ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_infrastructure_failure_log ENABLE ROW LEVEL SECURITY;

-- ── 3. Reservation (atomic, idempotent, advisory-locked) ──────────────────

CREATE OR REPLACE FUNCTION public.enterprise_reserve_ai_session(
  p_organization_id uuid,
  p_workspace_id uuid,
  p_user_id uuid,
  p_operation_type text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_ent jsonb;
  v_limit integer;
  v_period date := (date_trunc('month', now() at time zone 'utc'))::date;
  v_used integer;
  v_reservation_id uuid;
  v_request_id uuid;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'missing_idempotency_key');
  END IF;

  -- Replay protection: return the recorded decision without consuming again.
  SELECT id, request_id, outcome INTO v_existing
  FROM public.enterprise_ai_consumption
  WHERE reservation_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', v_existing.outcome IN ('reserved','finalized'),
      'reservation_id', v_existing.id,
      'request_id', v_existing.request_id,
      'replayed', true
    );
  END IF;

  v_ent := public._enterprise_entitlement_core(p_organization_id);
  IF v_ent ->> 'status' NOT IN ('active','grace') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'no_active_licence');
  END IF;
  v_limit := (v_ent ->> 'ai_session_limit')::integer;

  -- Serialize per-organization against concurrent reservations.
  PERFORM pg_advisory_xact_lock(hashtext('ent_ai_' || COALESCE(p_organization_id::text, 'none')));

  INSERT INTO public.enterprise_entitlement_usage (organization_id, period_start, ai_sessions_used)
  VALUES (p_organization_id, v_period, 0)
  ON CONFLICT (organization_id, period_start) DO NOTHING;

  SELECT u.ai_sessions_used INTO v_used
  FROM public.enterprise_entitlement_usage u
  WHERE u.organization_id = p_organization_id AND u.period_start = v_period
  FOR UPDATE;

  IF v_limit IS NOT NULL AND COALESCE(v_used, 0) >= v_limit THEN
    PERFORM public.enterprise_evaluate_usage_alerts(p_organization_id, v_period);
    RETURN jsonb_build_object('allowed', false, 'reason', 'ai_session_limit_reached',
      'used', COALESCE(v_used, 0), 'limit_value', v_limit);
  END IF;

  UPDATE public.enterprise_entitlement_usage
  SET ai_sessions_used = ai_sessions_used + 1, updated_at = now()
  WHERE organization_id = p_organization_id AND period_start = v_period
  RETURNING ai_sessions_used INTO v_used;

  INSERT INTO public.enterprise_ai_consumption
    (reservation_key, organization_id, workspace_id, user_id, operation_type, period_start)
  VALUES
    (p_idempotency_key, p_organization_id, p_workspace_id, p_user_id, p_operation_type, v_period)
  RETURNING id, request_id INTO v_reservation_id, v_request_id;

  PERFORM public.enterprise_evaluate_usage_alerts(p_organization_id, v_period);

  RETURN jsonb_build_object('allowed', true, 'reservation_id', v_reservation_id,
    'request_id', v_request_id, 'used', v_used, 'limit_value', v_limit);
END;
$$;

-- ── 4. Finalization and reconciliation ────────────────────────────────────

CREATE OR REPLACE FUNCTION public.enterprise_finalize_ai_consumption(
  p_reservation_id uuid,
  p_provider text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_session_id text,
  p_estimated_cost_usd numeric
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated record;
BEGIN
  UPDATE public.enterprise_ai_consumption
  SET provider = p_provider,
      model = p_model,
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      session_id = COALESCE(p_session_id, session_id),
      estimated_cost_usd = p_estimated_cost_usd,
      outcome = 'finalized',
      finalized_at = now()
  WHERE id = p_reservation_id AND outcome = 'reserved'
  RETURNING reservation_key INTO v_updated;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('finalized', false);
  END IF;
  RETURN jsonb_build_object('finalized', true, 'reservation_key', v_updated.reservation_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.enterprise_reconcile_ai_consumption(
  p_reservation_id uuid,
  p_outcome text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row record;
BEGIN
  IF p_outcome NOT IN ('released','failed_pre_cost','failed_post_cost') THEN
    RETURN jsonb_build_object('reconciled', false, 'reason', 'invalid_outcome');
  END IF;

  SELECT organization_id, period_start, outcome INTO v_row
  FROM public.enterprise_ai_consumption
  WHERE id = p_reservation_id AND outcome = 'reserved'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('reconciled', false, 'reason', 'not_in_reserved_state');
  END IF;

  UPDATE public.enterprise_ai_consumption
  SET outcome = p_outcome, finalized_at = now()
  WHERE id = p_reservation_id;

  -- Return the allowance only when the provider was never reached.
  IF p_outcome IN ('released','failed_pre_cost') AND v_row.organization_id IS NOT NULL THEN
    UPDATE public.enterprise_entitlement_usage
    SET ai_sessions_used = GREATEST(ai_sessions_used - 1, 0), updated_at = now()
    WHERE organization_id = v_row.organization_id AND period_start = v_row.period_start;
  END IF;

  RETURN jsonb_build_object('reconciled', true, 'outcome', p_outcome);
END;
$$;

-- ── 5. Infrastructure failure recording (deduplicated admin alerts) ───────

CREATE OR REPLACE FUNCTION public.enterprise_record_infrastructure_failure(
  p_organization_id uuid,
  p_operation_type text,
  p_detail text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recent integer;
  v_admin uuid;
BEGIN
  BEGIN
    INSERT INTO public.enterprise_infrastructure_failure_log (organization_id, operation_type, detail)
    VALUES (p_organization_id, p_operation_type, left(COALESCE(p_detail, ''), 1000));

    -- Deduplicate: at most one platform-admin alert per org+operation+hour.
    SELECT count(*) INTO v_recent
    FROM public.enterprise_infrastructure_failure_log
    WHERE organization_id = p_organization_id
      AND operation_type = p_operation_type
      AND created_at > now() - interval '1 hour';
    IF v_recent > 1 THEN
      RETURN;
    END IF;

    FOR v_admin IN SELECT id FROM public.admins
    LOOP
      BEGIN
        INSERT INTO public.notifications (user_id, type, title, content, related_id, related_type)
        VALUES (
          v_admin,
          'enterprise_infrastructure_alert',
          'AI operation infrastructure failure',
          'An AI operation (' || p_operation_type || ') could not be authorized or completed for organization '
            || COALESCE(p_organization_id::text, 'unknown') || '. Affected users receive a retryable message; no unbounded provider spend occurred. Detail: '
            || left(COALESCE(p_detail, ''), 300),
          p_organization_id,
          'organization'
        );
      EXCEPTION WHEN OTHERS THEN
        -- Alerting must never break the billable operation's error path.
        NULL;
      END;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- Recording must never break the caller's response path.
    NULL;
  END;
END;
$$;

-- ── 6. Platform-admin usage intelligence (confidential costs) ─────────────

CREATE OR REPLACE FUNCTION public.get_enterprise_ai_consumption_admin(p_period_start date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period date := COALESCE(p_period_start, (date_trunc('month', now() at time zone 'utc'))::date);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized: platform administrator access required';
  END IF;

  RETURN jsonb_build_object(
    'period_start', v_period,
    'by_operation', (
      SELECT COALESCE(jsonb_object_agg(operation_type, jsonb_build_object(
        'calls', calls, 'finalized', finalized, 'reserved', reserved,
        'released', released, 'failed_pre_cost', failed_pre_cost, 'failed_post_cost', failed_post_cost,
        'input_tokens', in_tok, 'output_tokens', out_tok, 'estimated_cost_usd', est_cost)), '[]'::jsonb)
      FROM (
        SELECT operation_type,
               count(*) AS calls,
               count(*) FILTER (WHERE outcome = 'finalized') AS finalized,
               count(*) FILTER (WHERE outcome = 'reserved') AS reserved,
               count(*) FILTER (WHERE outcome = 'released') AS released,
               count(*) FILTER (WHERE outcome = 'failed_pre_cost') AS failed_pre_cost,
               count(*) FILTER (WHERE outcome = 'failed_post_cost') AS failed_post_cost,
               COALESCE(sum(input_tokens), 0) AS in_tok,
               COALESCE(sum(output_tokens), 0) AS out_tok,
               COALESCE(sum(estimated_cost_usd), 0) AS est_cost
        FROM public.enterprise_ai_consumption
        WHERE period_start = v_period
        GROUP BY operation_type
      ) agg
    ),
    'by_model', (
      SELECT COALESCE(jsonb_object_agg(model, jsonb_build_object(
        'calls', calls, 'input_tokens', in_tok, 'output_tokens', out_tok, 'estimated_cost_usd', est_cost)), '[]'::jsonb)
      FROM (
        SELECT model, count(*) AS calls,
               COALESCE(sum(input_tokens), 0) AS in_tok,
               COALESCE(sum(output_tokens), 0) AS out_tok,
               COALESCE(sum(estimated_cost_usd), 0) AS est_cost
        FROM public.enterprise_ai_consumption
        WHERE period_start = v_period AND model IS NOT NULL
        GROUP BY model
      ) agg
    ),
    'by_workspace', (
      SELECT COALESCE(jsonb_object_agg(COALESCE(workspace_id::text, 'none'), jsonb_build_object(
        'calls', calls, 'estimated_cost_usd', est_cost)), '[]'::jsonb)
      FROM (
        SELECT workspace_id, count(*) AS calls,
               COALESCE(sum(estimated_cost_usd), 0) AS est_cost
        FROM public.enterprise_ai_consumption
        WHERE period_start = v_period
        GROUP BY workspace_id
      ) agg
    ),
    'by_organization', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'organization_id', organization_id, 'calls', calls,
        'input_tokens', in_tok, 'output_tokens', out_tok, 'estimated_cost_usd', est_cost)), '[]'::jsonb)
      FROM (
        SELECT organization_id, count(*) AS calls,
               COALESCE(sum(input_tokens), 0) AS in_tok,
               COALESCE(sum(output_tokens), 0) AS out_tok,
               COALESCE(sum(estimated_cost_usd), 0) AS est_cost
        FROM public.enterprise_ai_consumption
        WHERE period_start = v_period
        GROUP BY organization_id
      ) agg
    ),
    'outcomes', (
      SELECT COALESCE(jsonb_object_agg(outcome, cnt), '[]'::jsonb)
      FROM (
        SELECT outcome, count(*) AS cnt
        FROM public.enterprise_ai_consumption
        WHERE period_start = v_period
        GROUP BY outcome
      ) agg
    ),
    'infrastructure_failures', (
      SELECT count(*) FROM public.enterprise_infrastructure_failure_log
      WHERE created_at >= date_trunc('month', now() at time zone 'utc')
    ),
    'estimated_total_cost_usd', (
      SELECT COALESCE(sum(estimated_cost_usd), 0) FROM public.enterprise_ai_consumption
      WHERE period_start = v_period
    )
  );
END;
$$;

-- ── 7. Customer-facing usage summary (no provider costs) ──────────────────

CREATE OR REPLACE FUNCTION public.get_organization_ai_usage_summary(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_period date := (date_trunc('month', now() at time zone 'utc'))::date;
  v_ent jsonb;
BEGIN
  IF p_organization_id IS NULL THEN
    RETURN jsonb_build_object('error', 'no_organization');
  END IF;
  SELECT public.get_organization_role(p_organization_id, v_uid) INTO v_role;
  IF NOT (
    v_role IN ('owner','admin')
    OR EXISTS (SELECT 1 FROM public.admins WHERE admins.id = v_uid)
  ) THEN
    RETURN jsonb_build_object('error', 'not_authorized');
  END IF;

  v_ent := public._enterprise_entitlement_core(p_organization_id);

  -- Customer-facing: session counts only — never provider costs or margins.
  RETURN jsonb_build_object(
    'period_start', v_period,
    'ai_session_limit', v_ent -> 'ai_session_limit',
    'ai_sessions_used', v_ent -> 'usage' -> 'ai_sessions_used',
    'by_operation', (
      SELECT COALESCE(jsonb_object_agg(operation_type, cnt), '[]'::jsonb)
      FROM (
        SELECT operation_type, count(*) AS cnt
        FROM public.enterprise_ai_consumption
        WHERE organization_id = p_organization_id AND period_start = v_period
        GROUP BY operation_type
      ) agg
    ),
    'outcomes', (
      SELECT COALESCE(jsonb_object_agg(outcome, cnt), '[]'::jsonb)
      FROM (
        SELECT outcome, count(*) AS cnt
        FROM public.enterprise_ai_consumption
        WHERE organization_id = p_organization_id AND period_start = v_period
        GROUP BY outcome
      ) agg
    )
  );
END;
$$;

-- ── 8. Privileges ─────────────────────────────────────────────────────────

REVOKE EXECUTE ON FUNCTION public.enterprise_reserve_ai_session(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_finalize_ai_consumption(uuid, text, text, integer, integer, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_reconcile_ai_consumption(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enterprise_record_infrastructure_failure(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_enterprise_ai_consumption_admin(date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_organization_ai_usage_summary(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.enterprise_reserve_ai_session(uuid, uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_finalize_ai_consumption(uuid, text, text, integer, integer, text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_reconcile_ai_consumption(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_record_infrastructure_failure(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_enterprise_ai_consumption_admin(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_organization_ai_usage_summary(uuid) TO authenticated;
