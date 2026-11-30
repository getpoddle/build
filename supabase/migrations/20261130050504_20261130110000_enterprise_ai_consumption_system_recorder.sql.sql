/*
# Phase 2B.1b — System-Side AI Consumption Recorder

1. Purpose
   Complements `enterprise_reserve_ai_session` (which meters allowance-counted
   War Room sessions) with a recorder for AI operations that ARE billable to
   the provider but must NOT consume an organization's session allowance —
   synthesis and other follow-up model work already paid for by the chat turn
   that triggered them. Part of the same Phase 2B.1 engine; nothing replaced.

2. New Functions
   - `enterprise_record_ai_consumption_system(p_organization_id,
     p_workspace_id, p_user_id, p_operation_type, p_provider, p_model,
     p_input_tokens, p_output_tokens, p_session_id, p_estimated_cost_usd,
     p_outcome, p_reservation_key)` — inserts one ledger row into
     `enterprise_ai_consumption` for a completed (or failed) billable
     operation without touching `enterprise_entitlement_usage`. The UNIQUE
     `reservation_key` keeps replays idempotent. `p_outcome` must be
     'finalized', 'failed_pre_cost' or 'failed_post_cost'. Service-role
     EXECUTE only.

3. Security
   - RLS and policies unchanged (deny-by-default; reads via SECURITY DEFINER
     functions). Provider costs remain confidential (admin-only readers).
   - No Stripe calls; no conversion into customer charges.
*/

CREATE OR REPLACE FUNCTION public.enterprise_record_ai_consumption_system(
  p_organization_id uuid,
  p_workspace_id uuid,
  p_user_id uuid,
  p_operation_type text,
  p_provider text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_session_id text,
  p_estimated_cost_usd numeric,
  p_outcome text DEFAULT 'finalized',
  p_reservation_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key text := COALESCE(p_reservation_key, 'sys-' || gen_random_uuid()::text);
  v_id uuid;
BEGIN
  IF p_outcome NOT IN ('finalized','failed_pre_cost','failed_post_cost') THEN
    RETURN jsonb_build_object('recorded', false, 'reason', 'invalid_outcome');
  END IF;

  INSERT INTO public.enterprise_ai_consumption
    (reservation_key, organization_id, workspace_id, user_id, operation_type,
     provider, model, input_tokens, output_tokens, session_id,
     estimated_cost_usd, outcome, finalized_at)
  VALUES
    (v_key, p_organization_id, p_workspace_id, p_user_id, p_operation_type,
     p_provider, p_model, p_input_tokens, p_output_tokens, p_session_id,
     p_estimated_cost_usd, p_outcome, CASE WHEN p_outcome = 'finalized' THEN now() ELSE NULL END)
  ON CONFLICT (reservation_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('recorded', v_id IS NOT NULL, 'reservation_key', v_key);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enterprise_record_ai_consumption_system(uuid, uuid, uuid, text, text, text, integer, integer, text, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_record_ai_consumption_system(uuid, uuid, uuid, text, text, text, integer, integer, text, numeric, text, text) TO service_role;
