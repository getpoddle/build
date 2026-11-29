-- ===== create_external_decision_atomic =====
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
$function$


-- ===== enforce_decision_status_permission =====
CREATE OR REPLACE FUNCTION public.enforce_decision_status_permission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  requires_approval boolean;
  matching_approval_id uuid;
  locked_statuses text[] := ARRAY['committed', 'implemented', 'reviewed'];
  approver_uid uuid;
  is_domain_owner boolean := false;
  has_any_domain_owner boolean := false;
BEGIN
  IF NEW.organization_id IS NOT NULL
     AND (
       NEW.decision_status IS DISTINCT FROM OLD.decision_status
       OR NEW.decision_category IS DISTINCT FROM OLD.decision_category
     )
  THEN
    approver_uid := auth.uid();

    -- Check whether this workspace's current decision_category has a
    -- specific Decision Owner or Backup Owner assigned. If so, that person
    -- (not just any org owner/admin) is allowed to change status/category.
    SELECT
      (d.owner_user_id = approver_uid OR d.backup_owner_user_id = approver_uid),
      (d.owner_user_id IS NOT NULL OR d.backup_owner_user_id IS NOT NULL)
    INTO is_domain_owner, has_any_domain_owner
    FROM domain_owners d
    WHERE d.workspace_id = NEW.id AND d.category_key = NEW.decision_category;

    IF has_any_domain_owner THEN
      IF NOT COALESCE(is_domain_owner, false) AND get_organization_role(NEW.organization_id, approver_uid) NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Only the assigned decision owner, backup owner, or an organization owner/admin can change decision status or category';
      END IF;
    ELSE
      IF get_organization_role(NEW.organization_id, approver_uid) NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Only organization owners or admins can change decision status or category on an organization-linked workspace';
      END IF;
    END IF;

    IF NEW.decision_status = ANY(locked_statuses) AND NOT (OLD.decision_status = ANY(locked_statuses)) THEN
      SELECT require_approval_for_commit INTO requires_approval
      FROM organizations WHERE id = NEW.organization_id;

      IF requires_approval THEN
        SELECT id INTO matching_approval_id
        FROM decision_approvals
        WHERE workspace_id = NEW.id
          AND status = 'approved'
          AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1;

        IF matching_approval_id IS NULL THEN
          RAISE EXCEPTION 'This organization requires a fresh approved decision_approvals request before a decision can be committed';
        END IF;

        UPDATE decision_approvals
        SET consumed_at = now()
        WHERE id = matching_approval_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$


-- ===== guard_external_provenance =====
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
END $function$


-- ===== guard_outcome_audit_events =====
CREATE OR REPLACE FUNCTION public.guard_outcome_audit_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    IF NEW.event_type IN (
        'outcome_plan_created',
        'outcome_plan_updated',
        'outcome_metric_created',
        'outcome_metric_updated',
        'outcome_metric_removed',
        'outcome_measurement_recorded',
        'outcome_review_submitted',
        'outcome_evidence_linked'
    )
    AND current_user IN (
        'authenticated',
        'anon',
        'authenticator'
    ) THEN
        RAISE EXCEPTION
            'Outcome audit events must be generated by authorized server functions'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$function$


-- ===== guard_workspace_organization =====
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
$function$


