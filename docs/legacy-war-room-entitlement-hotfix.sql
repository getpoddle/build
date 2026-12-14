CREATE OR REPLACE FUNCTION public.enterprise_has_capability(p_organization_id uuid, p_capability text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
v_ent jsonb;
v_caps jsonb;
BEGIN
IF p_organization_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.organizations WHERE id = p_organization_id) AND NOT EXISTS (SELECT 1 FROM public.enterprise_accounts WHERE organization_id = p_organization_id) AND NOT EXISTS (SELECT 1 FROM public.enterprise_licences WHERE organization_id = p_organization_id) THEN
RETURN true;
END IF;
v_ent := public._enterprise_entitlement_core(p_organization_id);
IF v_ent ->> 'status' NOT IN ('active','grace') THEN
RETURN false;
END IF;
v_caps := v_ent -> 'capabilities';
IF v_caps IS NULL OR v_caps = 'null'::jsonb THEN
RETURN true;  -- not contractually configured: default allow
END IF;
RETURN v_caps ? p_capability;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.enterprise_reserve_ai_session(p_organization_id uuid, p_workspace_id uuid, p_user_id uuid, p_operation_type text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

IF p_organization_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.organizations WHERE id = p_organization_id) AND NOT EXISTS (SELECT 1 FROM public.enterprise_accounts WHERE organization_id = p_organization_id) AND NOT EXISTS (SELECT 1 FROM public.enterprise_licences WHERE organization_id = p_organization_id) THEN
RETURN jsonb_build_object('allowed', true, 'reason', 'legacy_non_enterprise');
END IF;
v_ent := public._enterprise_entitlement_core(p_organization_id);
IF v_ent ->> 'status' NOT IN ('active','grace') THEN
RETURN jsonb_build_object('allowed', false, 'reason', 'no_active_licence');
END IF;
v_limit := (v_ent ->> 'ai_session_limit')::integer;

-- Serialize per-organization against concurrent reservations.
PERFORM pg_advisory_xact_lock(hashtext('ent_ai_' || COALESCE(p_organization_id::text, 'none')));

-- Replay protection: return the recorded decision without consuming again.
SELECT id, request_id, outcome, organization_id, workspace_id, user_id, operation_type INTO v_existing
FROM public.enterprise_ai_consumption
WHERE reservation_key = p_idempotency_key;
IF FOUND THEN
IF v_existing.organization_id IS DISTINCT FROM p_organization_id OR v_existing.workspace_id IS DISTINCT FROM p_workspace_id OR v_existing.user_id IS DISTINCT FROM p_user_id OR v_existing.operation_type IS DISTINCT FROM p_operation_type THEN
RETURN jsonb_build_object('allowed',false,'reason','idempotency_conflict');
END IF;
RETURN jsonb_build_object(
'allowed', v_existing.outcome IN ('reserved','finalized'),
'reservation_id', v_existing.id,
'request_id', v_existing.request_id,
'replayed', true
);
END IF;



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
$function$
;
REVOKE EXECUTE ON FUNCTION public.enterprise_reserve_ai_session(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_reserve_ai_session(uuid,uuid,uuid,text,text) TO service_role;
