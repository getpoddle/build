-- ===== accept_organization_invite(p_token uuid) =====
CREATE OR REPLACE FUNCTION public.accept_organization_invite(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_invite record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('error', 'Not signed in');
  END IF;

  SELECT email INTO v_user_email FROM profiles WHERE id = v_uid;

  SELECT * INTO v_invite
  FROM organization_invites
  WHERE token = p_token
    AND expires_at > now()
    AND accepted_at IS NULL;

  IF v_invite IS NULL THEN
    RETURN jsonb_build_object('error', 'Invalid or expired invite');
  END IF;

  IF lower(v_user_email) IS DISTINCT FROM lower(v_invite.invited_email) THEN
    RETURN jsonb_build_object('error', 'This invite was sent to a different email address');
  END IF;

  IF EXISTS (
    SELECT 1 FROM organization_members
    WHERE organization_id = v_invite.organization_id AND user_id = v_uid
  ) THEN
    UPDATE organization_invites SET accepted_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('already_member', true, 'organization_id', v_invite.organization_id);
  END IF;

  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_invite.organization_id, v_uid, v_invite.role);

  UPDATE organization_invites SET accepted_at = now() WHERE id = v_invite.id;

  RETURN jsonb_build_object('organization_id', v_invite.organization_id);
END;
$function$


-- ===== create_external_decision_atomic(p_actor uuid, p_details jsonb, p_paid boolean, p_expiry timestamp with time zone, p_plan text) =====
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


-- ===== create_organization(p_name text) =====
CREATE OR REPLACE FUNCTION public.create_organization(p_name text)
 RETURNS TABLE(id uuid, name text, slug text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_base_slug text;
  v_slug text;
  v_suffix text;
  v_org_id uuid;
  v_attempt int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF trim(p_name) = '' THEN
    RAISE EXCEPTION 'Organization name cannot be empty';
  END IF;

  -- Slugify: lowercase, replace non-alphanumeric with hyphens, trim
  v_base_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := trim(both '-' from v_base_slug);
  IF v_base_slug = '' THEN
    v_base_slug := 'org';
  END IF;

  v_slug := v_base_slug;

  -- Resolve slug collisions with a short random suffix, a few attempts
  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM organizations o WHERE o.slug = v_slug);
    v_attempt := v_attempt + 1;
    IF v_attempt > 10 THEN
      RAISE EXCEPTION 'Could not generate a unique organization slug, please try a different name';
    END IF;
    v_suffix := substr(md5(random()::text), 1, 5);
    v_slug := v_base_slug || '-' || v_suffix;
  END LOOP;

  INSERT INTO organizations (name, slug, owner_id)
  VALUES (trim(p_name), v_slug, v_uid)
  RETURNING organizations.id INTO v_org_id;

  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_org_id, v_uid, 'owner');

  RETURN QUERY SELECT v_org_id, trim(p_name), v_slug;
END;
$function$


-- ===== create_organization_invite(p_organization_id uuid, p_email text, p_role text) =====
CREATE OR REPLACE FUNCTION public.create_organization_invite(p_organization_id uuid, p_email text, p_role text DEFAULT 'member'::text)
 RETURNS TABLE(id uuid, token uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_caller_role text;
  v_id uuid;
  v_token uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  v_caller_role := public.get_organization_role(
    p_organization_id,
    v_uid
  );

  IF v_caller_role NOT IN ('owner', 'admin')
     OR v_caller_role IS NULL THEN
    RAISE EXCEPTION
      'Only organization owners or admins can invite members';
  END IF;

  IF p_role NOT IN ('owner', 'admin', 'member')
     OR p_role IS NULL THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  -- Only existing owners can appoint owners or admins.
  IF p_role IN ('owner', 'admin')
     AND v_caller_role <> 'owner' THEN
    RAISE EXCEPTION
      'Only organization owners can assign privileged roles';
  END IF;

  INSERT INTO public.organization_invites (
    organization_id,
    invited_email,
    role,
    invited_by
  )
  VALUES (
    p_organization_id,
    lower(trim(p_email)),
    p_role,
    v_uid
  )
  RETURNING
    organization_invites.id,
    organization_invites.token
  INTO v_id, v_token;

  RETURN QUERY SELECT v_id, v_token;
END;
$function$


-- ===== get_organization_governance_dashboard(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) =====
CREATE OR REPLACE FUNCTION public.get_organization_governance_dashboard(p_organization_id uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_role text;
    v_result jsonb;
BEGIN

    -- 1. Authentication and organization authorization

    IF v_user_id IS NULL
       OR p_organization_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    SELECT role
    INTO v_role
    FROM public.organization_members
    WHERE organization_id = p_organization_id
      AND user_id = v_user_id;

    IF v_role IS NULL
       OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION
            'Organization administrator access required'
            USING ERRCODE = '42501';
    END IF;

    IF p_from IS NOT NULL
       AND p_to IS NOT NULL
       AND p_from >= p_to THEN
        RAISE EXCEPTION 'Invalid date range'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Establish organization-scoped decision cohort

    WITH scoped AS MATERIALIZED (
        SELECT
            w.id,
            w.created_at,
            w.decision_origin,
            w.decision_origin_model,
            w.decision_category,
            w.decision_status
        FROM public.workspaces w
        WHERE w.organization_id = p_organization_id
          AND (p_from IS NULL OR w.created_at >= p_from)
          AND (p_to IS NULL OR w.created_at < p_to)
    ),

    -- 3. Current authorization state

    authorization_summary AS (
        SELECT
            s.id,
            l.status,
            CASE
                WHEN l.status = 'approved'
                 AND EXISTS (
                    SELECT 1
                    FROM public.decision_owner_signoffs os
                    WHERE os.workspace_id = s.id
                      AND os.version_id = l.current_version_id
                 )
                THEN 'owner_signoff'

                WHEN l.status = 'approved'
                 AND l.decided_by IS NOT NULL
                 AND l.submitted_by IS NOT NULL
                 AND l.decided_by <> l.submitted_by
                THEN 'recorded_independent_approval'

                WHEN l.status = 'approved'
                THEN 'other_approved'

                WHEN l.status IS NULL
                THEN 'not_started'

                ELSE l.status
            END AS authorization_type
        FROM scoped s
        LEFT JOIN public.decision_lifecycles l
            ON l.workspace_id = s.id
    ),

    -- 4. Evidence metrics

    claims AS MATERIALIZED (
        SELECT c.*
        FROM public.decision_claims c
        JOIN scoped s ON s.id = c.workspace_id
    ),

    -- 5. Latest decision quality scores

    latest_synthesis AS (
        SELECT DISTINCT ON (ws.workspace_id)
            ws.workspace_id,
            ws.decision_health_score,
            ws.financial_score,
            ws.operational_score,
            ws.alignment_score
        FROM public.workspace_synthesis ws
        JOIN scoped s ON s.id = ws.workspace_id
        ORDER BY
            ws.workspace_id,
            ws.generated_at DESC NULLS LAST,
            ws.id DESC
    ),

    -- 6. Decision accountability

    ownership AS (
        SELECT
            s.id,

            EXISTS (
                SELECT 1
                FROM public.domain_owners d
                WHERE d.workspace_id = s.id
                  AND d.category_key = s.decision_category
                  AND d.owner_user_id IS NOT NULL
            ) AS has_owner,

            EXISTS (
                SELECT 1
                FROM public.domain_owners d
                WHERE d.workspace_id = s.id
                  AND d.category_key = s.decision_category
                  AND d.owner_user_id IS NOT NULL
                  AND d.backup_owner_user_id IS NOT NULL
            ) AS has_owner_and_backup

        FROM scoped s
    )

    SELECT jsonb_build_object(

        'organization_id', p_organization_id,

        'generated_at', now(),

        'date_range', jsonb_build_object(
            'from', p_from,
            'to', p_to,
            'basis', 'workspace_created_at'
        ),

        -- 7. Executive overview

        'overview', (
            SELECT jsonb_build_object(

                'total_decisions', count(*),

                'human_decisions', count(*) FILTER (
                    WHERE decision_origin = 'human'
                ),

                'ai_decisions', count(*) FILTER (
                    WHERE decision_origin IN (
                        'openai',
                        'anthropic',
                        'google',
                        'microsoft',
                        'internal_ai'
                    )
                ),

                'unspecified_origin', count(*) FILTER (
                    WHERE decision_origin IS NULL
                ),

                'other_origin', count(*) FILTER (
                    WHERE decision_origin IS NOT NULL
                      AND decision_origin NOT IN (
                        'human',
                        'openai',
                        'anthropic',
                        'google',
                        'microsoft',
                        'internal_ai'
                      )
                )

            )
            FROM scoped
        ),

        -- 8. Decision origin distribution

        'origins', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    coalesce(
                        decision_origin,
                        'unspecified'
                    ) AS origin,
                    count(*) AS total
                FROM scoped
                GROUP BY 1
                ORDER BY total DESC, origin
            ) x
        ),

        -- 9. AI model distribution

        'models', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    decision_origin AS provider,
                    decision_origin_model AS model,
                    count(*) AS total
                FROM scoped
                WHERE decision_origin_model IS NOT NULL
                  AND btrim(decision_origin_model) <> ''
                  AND decision_origin IN (
                    'openai',
                    'anthropic',
                    'google',
                    'microsoft',
                    'internal_ai'
                  )
                GROUP BY 1, 2
                ORDER BY total DESC, provider, model
            ) x
        ),

        -- 10. Authorization intelligence

        'authorization', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    authorization_type AS status,
                    count(*) AS total
                FROM authorization_summary
                GROUP BY 1
                ORDER BY status
            ) x
        ),

        -- 11. Individual approval request analytics

        'approval_requests', (
            SELECT jsonb_build_object(

                'total', count(*),

                'pending', count(*) FILTER (
                    WHERE r.outcome = 'pending'
                ),

                'withdrawn', count(*) FILTER (
                    WHERE r.outcome = 'withdrawn'
                ),

                'superseded', count(*) FILTER (
                    WHERE r.outcome = 'superseded'
                ),

                'average_completed_review_hours',
                    round(
                        avg(
                            extract(epoch FROM (
                                r.decided_at - r.submitted_at
                            )) / 3600
                        ) FILTER (
                            WHERE r.decided_at >= r.submitted_at
                              AND r.outcome IN (
                                'approved',
                                'rejected',
                                'changes_requested'
                              )
                        ),
                        2
                    )

            )
            FROM public.decision_approval_requests r
            JOIN scoped s ON s.id = r.workspace_id
        ),

        -- 12. Separate organization approval mechanism

        'organization_approvals', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    a.status,
                    count(*) AS total
                FROM public.decision_approvals a
                JOIN scoped s ON s.id = a.workspace_id
                WHERE a.organization_id = p_organization_id
                GROUP BY a.status
                ORDER BY a.status
            ) x
        ),

        -- 13. Evidence intelligence

        'evidence', (
            SELECT jsonb_build_object(

                'total_claims', count(*),

                'verified', count(*) FILTER (
                    WHERE verification_status = 'verified'
                ),

                'not_verified', count(*) FILTER (
                    WHERE verification_status = 'not_verified'
                ),

                'pending', count(*) FILTER (
                    WHERE verification_status = 'pending'
                ),

                'other_or_unknown', count(*) FILTER (
                    WHERE verification_status IS NULL
                       OR verification_status NOT IN (
                           'verified',
                           'not_verified',
                           'pending'
                       )
                ),

                'verification_rate',
                    round(
                        100.0 * count(*) FILTER (
                            WHERE verification_status = 'verified'
                        ) / nullif(count(*), 0),
                        1
                    ),

                'expired_verified_claims', count(*) FILTER (
                    WHERE verification_status = 'verified'
                      AND coalesce(
                          verified_at,
                          last_verified_at
                      ) + make_interval(
                          days => validity_period_days
                      ) < now()
                ),

                'supporting_files', (
                    SELECT count(*)
                    FROM public.decision_evidence_files f
                    JOIN scoped s ON s.id = f.workspace_id
                ),

                'claims_with_linked_files', (
                    SELECT count(DISTINCT ce.claim_id)
                    FROM public.decision_claim_evidence ce
                    JOIN claims c
                        ON c.id = ce.claim_id
                       AND c.workspace_id = ce.workspace_id
                )

            )
            FROM claims
        ),

        -- 14. Decision quality intelligence

        'quality', (
            SELECT jsonb_build_object(

                'assessed_decisions', count(*) FILTER (
                    WHERE decision_health_score IS NOT NULL
                ),

                'average_health',
                    round(avg(decision_health_score), 1),

                'average_alignment',
                    round(avg(alignment_score), 1),

                'average_financial_score',
                    round(avg(financial_score), 1),

                'average_operational_score',
                    round(avg(operational_score), 1)

            )
            FROM latest_synthesis
        ),

        -- 15. Accountability intelligence

        'accountability', (
            SELECT jsonb_build_object(

                'owner_and_backup', count(*) FILTER (
                    WHERE has_owner_and_backup
                ),

                'owner_only', count(*) FILTER (
                    WHERE has_owner
                      AND NOT has_owner_and_backup
                ),

                'no_category_owner', count(*) FILTER (
                    WHERE NOT has_owner
                )

            )
            FROM ownership
        ),

        -- 16. Financial commitments by currency

        'financial_commitments', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    upper(btrim(f.currency)) AS currency,
                    sum(f.amount) AS total_amount,
                    count(*) AS commitment_count
                FROM public.decision_financial_commitments f
                JOIN scoped s ON s.id = f.workspace_id
                GROUP BY 1
                ORDER BY currency
            ) x
        ),

        -- 17. Decision challenges

        'challenges', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    c.status,
                    count(*) AS total
                FROM public.decision_challenges c
                JOIN scoped s ON s.id = c.workspace_id
                GROUP BY c.status
                ORDER BY c.status
            ) x
        ),

        -- 18. Operational status

        'operational_status', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    coalesce(
                        decision_status,
                        'unspecified'
                    ) AS status,
                    count(*) AS total
                FROM scoped
                GROUP BY 1
                ORDER BY status
            ) x
        ),

        -- 19. Monthly decision registration trends

        'registration_trends', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x) ORDER BY x.month),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    to_char(
                        date_trunc(
                            'month',
                            created_at AT TIME ZONE 'UTC'
                        ),
                        'YYYY-MM'
                    ) AS month,
                    count(*) AS total
                FROM scoped
                GROUP BY 1
            ) x
        ),

        -- 20. Historical decision health

        'health_trends', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x) ORDER BY x.month),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    h.month,
                    round(avg(h.health_score), 1)
                        AS average_health,
                    count(h.health_score)
                        AS assessed_decisions
                FROM (
                    SELECT DISTINCT ON (
                        sh.workspace_id,
                        date_trunc(
                            'month',
                            sh.generated_at AT TIME ZONE 'UTC'
                        )
                    )
                        sh.workspace_id,
                        to_char(
                            date_trunc(
                                'month',
                                sh.generated_at AT TIME ZONE 'UTC'
                            ),
                            'YYYY-MM'
                        ) AS month,
                        sh.decision_health_score AS health_score

                    FROM public.workspace_synthesis_history sh
                    JOIN scoped s ON s.id = sh.workspace_id

                    WHERE sh.generated_at IS NOT NULL
                      AND (
                          p_from IS NULL
                          OR sh.generated_at >= p_from
                      )
                      AND (
                          p_to IS NULL
                          OR sh.generated_at < p_to
                      )

                    ORDER BY
                        sh.workspace_id,
                        date_trunc(
                            'month',
                            sh.generated_at AT TIME ZONE 'UTC'
                        ),
                        sh.generated_at DESC,
                        sh.id DESC
                ) h
                GROUP BY h.month
            ) x
        ),

        -- 21. Audit activity

        'audit_activity', (
            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    e.event_type,
                    count(*) AS total
                FROM public.decision_events e
                JOIN scoped s ON s.id = e.workspace_id

                WHERE (p_from IS NULL OR e.created_at >= p_from)
                  AND (p_to IS NULL OR e.created_at < p_to)

                GROUP BY e.event_type
                ORDER BY total DESC, event_type
            ) x
        )

    )
    INTO v_result;

    RETURN v_result;

END;
$function$


-- ===== get_organization_pattern_intelligence(p_organization_id uuid, p_from timestamp with time zone, p_to timestamp with time zone) =====
CREATE OR REPLACE FUNCTION public.get_organization_pattern_intelligence(p_organization_id uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_role text;
    v_result jsonb;
BEGIN

    -- Authentication

    IF v_user_id IS NULL
       OR p_organization_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    -- Organization authorization

    SELECT role
    INTO v_role
    FROM public.organization_members
    WHERE organization_id = p_organization_id
      AND user_id = v_user_id;

    IF v_role IS NULL
       OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION
            'Organization administrator access required'
            USING ERRCODE = '42501';
    END IF;

    -- Validate reporting period

    IF p_from IS NOT NULL
       AND p_to IS NOT NULL
       AND p_from >= p_to THEN
        RAISE EXCEPTION 'Invalid date range'
            USING ERRCODE = '22023';
    END IF;

    WITH scoped AS MATERIALIZED (

        SELECT
            w.id,
            w.created_at,
            w.decision_category,
            w.decision_status
        FROM public.workspaces w
        WHERE w.organization_id = p_organization_id
          AND (p_from IS NULL OR w.created_at >= p_from)
          AND (p_to IS NULL OR w.created_at < p_to)

    ),

    -- Latest synthesis per decision

    synthesis AS MATERIALIZED (

        SELECT DISTINCT ON (ws.workspace_id)
            ws.workspace_id,
            ws.generated_at,
            ws.decision_health_score,
            ws.financial_score,
            ws.operational_score,
            ws.alignment_score,
            ws.cognitive_bias_flags,
            ws.risk_signals,
            ws.consensus_points,
            ws.conflict_zones,
            ws.blind_spots,
            ws.open_questions,
            ws.decision_velocity,
            ws.confidence_trajectory,
            ws.discussed_items
        FROM public.workspace_synthesis ws
        JOIN scoped s
            ON s.id = ws.workspace_id
        ORDER BY
            ws.workspace_id,
            ws.generated_at DESC NULLS LAST,
            ws.id DESC

    ),

    -- Latest training record per decision

    training AS MATERIALIZED (

        SELECT DISTINCT ON (t.workspace_id)
            t.workspace_id,
            t.decision_style,
            t.decision_health_score,
            t.quality_score
        FROM public.synthesis_training_pairs t
        JOIN scoped s
            ON s.id = t.workspace_id
        ORDER BY
            t.workspace_id,
            t.synthesis_at DESC NULLS LAST,
            t.updated_at DESC NULLS LAST,
            t.id DESC

    ),

    -- Cognitive bias extraction

    biases AS MATERIALIZED (

        SELECT
            s.workspace_id,
            lower(btrim(b.item->>'bias_name')) AS bias_key,
            btrim(b.item->>'bias_name') AS bias_name
        FROM synthesis s
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(
                    s.cognitive_bias_flags
                ) = 'array'
                THEN s.cognitive_bias_flags
                ELSE '[]'::jsonb
            END
        ) AS b(item)
        WHERE nullif(
            btrim(b.item->>'bias_name'), ''
        ) IS NOT NULL

    ),

    -- Risk signal extraction

    risks AS MATERIALIZED (

        SELECT
            s.workspace_id,
            coalesce(
                nullif(lower(btrim(r.item->>'category')), ''),
                'unspecified'
            ) AS category,
            coalesce(
                nullif(lower(btrim(r.item->>'severity')), ''),
                'unspecified'
            ) AS severity
        FROM synthesis s
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(s.risk_signals) = 'array'
                THEN s.risk_signals
                ELSE '[]'::jsonb
            END
        ) AS r(item)

    ),

    -- Consensus extraction

    consensus AS MATERIALIZED (

        SELECT
            s.workspace_id,

            CASE
                WHEN jsonb_typeof(
                    c.item->'confidence'
                ) = 'number'
                THEN (c.item->>'confidence')::numeric
                ELSE NULL
            END AS confidence,

            CASE
                WHEN jsonb_typeof(
                    c.item->'source_count'
                ) = 'number'
                THEN (c.item->>'source_count')::numeric
                ELSE NULL
            END AS source_count

        FROM synthesis s
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(
                    s.consensus_points
                ) = 'array'
                THEN s.consensus_points
                ELSE '[]'::jsonb
            END
        ) AS c(item)

    ),

    -- Agent conflict extraction

    conflicts AS MATERIALIZED (

        SELECT
            s.workspace_id,
            nullif(
                public.normalize_decision_agent(c.item->>'agent_a'), ''
            ) AS agent_a,
            nullif(
                public.normalize_decision_agent(c.item->>'agent_b'), ''
            ) AS agent_b,

            CASE
                WHEN jsonb_typeof(
                    c.item->'tension_level'
                ) = 'number'
                THEN (c.item->>'tension_level')::numeric
                ELSE NULL
            END AS tension_level

        FROM synthesis s
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(
                    s.conflict_zones
                ) = 'array'
                THEN s.conflict_zones
                ELSE '[]'::jsonb
            END
        ) AS c(item)

    ),

    -- Blind spot extraction

    blind_spots AS MATERIALIZED (

        SELECT
            s.workspace_id,
            nullif(
                btrim(b.item->>'area'), ''
            ) AS area
        FROM synthesis s
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(
                    s.blind_spots
                ) = 'array'
                THEN s.blind_spots
                ELSE '[]'::jsonb
            END
        ) AS b(item)

    ),

    -- Organization action items

    actions AS MATERIALIZED (

        SELECT
            a.id,
            a.workspace_id,
            a.status,
            a.priority,
            a.source_area,
            a.assignee_user_id,
            a.due_date,
            a.outcome,
            a.outcome_recorded_at
        FROM public.workspace_action_items a
        JOIN scoped s
            ON s.id = a.workspace_id

    ),

    -- Recorded discussion themes

    themes AS MATERIALIZED (

        SELECT
            s.workspace_id,
            lower(btrim(t.item)) AS theme
        FROM synthesis s
        CROSS JOIN LATERAL
            unnest(s.discussed_items) AS t(item)
        WHERE nullif(btrim(t.item), '') IS NOT NULL

    ),

    -- Internal category comparisons

    category_stats AS MATERIALIZED (

        SELECT
            coalesce(
                nullif(btrim(w.decision_category), ''),
                'unspecified'
            ) AS category,

            count(*) AS total_decisions,

            count(s.decision_health_score)
                AS assessed_decisions,

            round(
                avg(s.decision_health_score), 1
            ) AS average_health,

            round(
                avg(s.alignment_score), 1
            ) AS average_alignment,

            round(
                avg(s.operational_score), 1
            ) AS average_operational_score,

            round(
                avg(s.financial_score), 1
            ) AS average_financial_score

        FROM scoped w
        LEFT JOIN synthesis s
            ON s.workspace_id = w.id
        GROUP BY 1

    ),

    -- Metrics for recommendations

    metrics AS (

        SELECT

            (SELECT count(*) FROM scoped)
                AS total_decisions,

            (SELECT count(*) FROM synthesis)
                AS synthesized_decisions,

            (
                SELECT count(DISTINCT workspace_id)
                FROM biases
            ) AS decisions_with_biases,

            (
                SELECT count(*)
                FROM risks
                WHERE severity = 'critical'
            ) AS critical_risks,

            (
                SELECT count(*)
                FROM actions
                WHERE status IS DISTINCT FROM 'done'
                  AND due_date < current_date
            ) AS overdue_actions,

            (
                SELECT count(*)
                FROM actions
                WHERE status IS DISTINCT FROM 'done'
                  AND assignee_user_id IS NULL
            ) AS unassigned_actions,

            (
                SELECT count(*)
                FROM actions
                WHERE status = 'done'
                  AND (
                      outcome IS NULL
                      OR outcome = 'pending'
                  )
            ) AS completed_without_outcome,

            (
                SELECT round(avg(operational_score), 1)
                FROM synthesis
            ) AS average_operational_score,

            (
                SELECT count(*)
                FROM conflicts
                WHERE tension_level BETWEEN 80 AND 100
            ) AS high_tension_conflicts

    )

    SELECT jsonb_build_object(

        'organization_id', p_organization_id,

        'generated_at', now(),

        'date_range', jsonb_build_object(
            'from', p_from,
            'to', p_to,
            'basis', 'workspace_created_at',
            'snapshot', 'latest_available'
        ),

        -- 1. Intelligence coverage

        'coverage', (

            SELECT jsonb_build_object(
                'total_decisions', total_decisions,
                'synthesized_decisions',
                    synthesized_decisions,
                'unsynthesized_decisions',
                    total_decisions - synthesized_decisions,
                'training_records',
                    (SELECT count(*) FROM training),
                'coverage_rate',
                    round(
                        100.0 * synthesized_decisions
                        / nullif(total_decisions, 0),
                        1
                    )
            )
            FROM metrics

        ),

        -- 2. Bias Fingerprint

        'bias_fingerprint', (

            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(x)
                    ORDER BY x.decisions_affected DESC,
                             x.bias_name
                ),
                '[]'::jsonb
            )
            FROM (

                SELECT
                    min(bias_name) AS bias_name,
                    count(*) AS occurrences,
                    count(DISTINCT workspace_id)
                        AS decisions_affected,

                    round(
                        100.0
                        * count(DISTINCT workspace_id)
                        / nullif(
                            (SELECT count(*) FROM synthesis),
                            0
                        ),
                        1
                    ) AS prevalence

                FROM biases
                GROUP BY bias_key

            ) x

        ),

        -- 3. Decision Style

        'decision_styles', (

            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(x)
                    ORDER BY x.total DESC, x.style
                ),
                '[]'::jsonb
            )
            FROM (

                SELECT
                    coalesce(
                        nullif(btrim(decision_style), ''),
                        'unspecified'
                    ) AS style,
                    count(*) AS total
                FROM training
                GROUP BY 1

            ) x

        ),

        -- 4. Risk Intelligence

        'risk_intelligence', jsonb_build_object(

            'total_signals',
                (SELECT count(*) FROM risks),

            'decisions_with_risks',
                (
                    SELECT count(DISTINCT workspace_id)
                    FROM risks
                ),

            'severity_distribution', (

                SELECT coalesce(
                    jsonb_agg(
                        to_jsonb(x)
                        ORDER BY x.total DESC, x.severity
                    ),
                    '[]'::jsonb
                )
                FROM (

                    SELECT severity, count(*) AS total
                    FROM risks
                    GROUP BY severity

                ) x

            ),

            'category_distribution', (

                SELECT coalesce(
                    jsonb_agg(
                        to_jsonb(x)
                        ORDER BY x.total DESC, x.category
                    ),
                    '[]'::jsonb
                )
                FROM (

                    SELECT
                        category,
                        count(*) AS total,
                        count(DISTINCT workspace_id)
                            AS decisions_affected
                    FROM risks
                    GROUP BY category

                ) x

            ),

            'risk_matrix', (

                SELECT coalesce(
                    jsonb_agg(
                        to_jsonb(x)
                        ORDER BY x.category, x.severity
                    ),
                    '[]'::jsonb
                )
                FROM (

                    SELECT
                        category,
                        severity,
                        count(*) AS total
                    FROM risks
                    GROUP BY category, severity

                ) x

            )

        ),

        -- 5. Agent Alignment

        'agent_alignment', jsonb_build_object(

            'average_alignment_score', (

                SELECT round(avg(alignment_score), 1)
                FROM synthesis

            ),

            'total_conflicts',
                (SELECT count(*) FROM conflicts),

            'average_tension', (

                SELECT round(avg(tension_level), 1)
                FROM conflicts
                WHERE tension_level BETWEEN 0 AND 100

            ),

            'agent_pairs', (

                SELECT coalesce(
                    jsonb_agg(
                        to_jsonb(x)
                        ORDER BY x.conflicts DESC,
                                 x.agent_a,
                                 x.agent_b
                    ),
                    '[]'::jsonb
                )
                FROM (

                    SELECT
                        least(agent_a, agent_b) AS agent_a,
                        greatest(agent_a, agent_b) AS agent_b,
                        count(*) AS conflicts,

                        round(
                            avg(tension_level) FILTER (
                                WHERE tension_level
                                    BETWEEN 0 AND 100
                            ),
                            1
                        ) AS average_tension

                    FROM conflicts
                    WHERE agent_a IS NOT NULL
                      AND agent_b IS NOT NULL
                      AND agent_a <> agent_b
                    GROUP BY 1, 2

                ) x

            )

        ),

        -- 6. Consensus Intelligence

        'consensus_intelligence', (

            SELECT jsonb_build_object(

                'total_consensus_points', count(*),

                'decisions_with_consensus',
                    count(DISTINCT workspace_id),

                'average_confidence',
                    round(
                        avg(confidence) FILTER (
                            WHERE confidence BETWEEN 0 AND 100
                        ),
                        1
                    ),

                'average_source_count',
                    round(
                        avg(source_count) FILTER (
                            WHERE source_count >= 0
                        ),
                        1
                    ),

                'high_confidence_points',
                    count(*) FILTER (
                        WHERE confidence BETWEEN 80 AND 100
                    )

            )
            FROM consensus

        ),

        -- 7. Blind Spot Intelligence

        'blind_spot_intelligence', jsonb_build_object(

            'total_blind_spots',
                (SELECT count(*) FROM blind_spots),

            'decisions_with_blind_spots', (

                SELECT count(DISTINCT workspace_id)
                FROM blind_spots

            ),

            'recurring_areas', (

                SELECT coalesce(
                    jsonb_agg(
                        to_jsonb(x)
                        ORDER BY x.total DESC, x.area
                    ),
                    '[]'::jsonb
                )
                FROM (

                    SELECT
                        lower(area) AS area,
                        count(*) AS total,
                        count(DISTINCT workspace_id)
                            AS decisions_affected
                    FROM blind_spots
                    WHERE area IS NOT NULL
                    GROUP BY lower(area)
                    HAVING count(DISTINCT workspace_id) >= 2
                    ORDER BY total DESC, area
                    LIMIT 20

                ) x

            )

        ),

        -- 8. Action Track Record

        'action_track_record', (

            SELECT jsonb_build_object(

                'total_actions', count(*),

                'completed',
                    count(*) FILTER (
                        WHERE status = 'done'
                    ),

                'not_completed',
                    count(*) FILTER (
                        WHERE status IS DISTINCT FROM 'done'
                    ),

                'overdue',
                    count(*) FILTER (
                        WHERE status IS DISTINCT FROM 'done'
                          AND due_date < current_date
                    ),

                'unassigned',
                    count(*) FILTER (
                        WHERE status IS DISTINCT FROM 'done'
                          AND assignee_user_id IS NULL
                    ),

                'completion_rate',
                    round(
                        100.0 * count(*) FILTER (
                            WHERE status = 'done'
                        ) / nullif(count(*), 0),
                        1
                    ),

                'outcomes_recorded',
                    count(*) FILTER (
                        WHERE status = 'done'
                          AND outcome IS NOT NULL
                          AND outcome <> 'pending'
                    ),

                'succeeded',
                    count(*) FILTER (
                        WHERE status = 'done'
                          AND outcome = 'succeeded'
                    ),

                'failed',
                    count(*) FILTER (
                        WHERE status = 'done'
                          AND outcome = 'failed'
                    ),

                'reversed',
                    count(*) FILTER (
                        WHERE status = 'done'
                          AND outcome = 'reversed'
                    ),

                'abandoned',
                    count(*) FILTER (
                        WHERE status = 'done'
                          AND outcome = 'abandoned'
                    ),

                'completed_without_outcome',
                    count(*) FILTER (
                        WHERE status = 'done'
                          AND (
                              outcome IS NULL
                              OR outcome = 'pending'
                          )
                    ),

                'success_rate',
                    round(
                        100.0 * count(*) FILTER (
                            WHERE status = 'done'
                              AND outcome = 'succeeded'
                        )
                        / nullif(
                            count(*) FILTER (
                                WHERE status = 'done'
                                  AND outcome IS NOT NULL
                                  AND outcome <> 'pending'
                            ),
                            0
                        ),
                        1
                    )

            )
            FROM actions

        ),

        -- 9. Decision Velocity

        'decision_velocity', (

            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (

                SELECT
                    coalesce(
                        nullif(
                            lower(btrim(decision_velocity)), ''
                        ),
                        'unspecified'
                    ) AS velocity,
                    count(*) AS total
                FROM synthesis
                GROUP BY 1
                ORDER BY total DESC, velocity

            ) x

        ),

        -- 10. Confidence Trajectory

        'confidence_trajectory', (

            SELECT coalesce(
                jsonb_agg(to_jsonb(x)),
                '[]'::jsonb
            )
            FROM (

                SELECT
                    coalesce(
                        nullif(
                            lower(btrim(confidence_trajectory)),
                            ''
                        ),
                        'unspecified'
                    ) AS trajectory,
                    count(*) AS total
                FROM synthesis
                GROUP BY 1
                ORDER BY total DESC, trajectory

            ) x

        ),

        -- 11. Recurring Discussion Themes

        'recurring_themes', (

            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(x)
                    ORDER BY x.decisions_affected DESC,
                             x.theme
                ),
                '[]'::jsonb
            )
            FROM (

                SELECT
                    theme,
                    count(DISTINCT workspace_id)
                        AS decisions_affected
                FROM themes
                GROUP BY theme
                HAVING count(DISTINCT workspace_id) >= 2
                ORDER BY decisions_affected DESC, theme
                LIMIT 20

            ) x

        ),

        -- 12. Internal Benchmark Intelligence

        'internal_benchmarks', (

            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(x)
                    ORDER BY x.total_decisions DESC,
                             x.category
                ),
                '[]'::jsonb
            )
            FROM category_stats x

        ),

        -- 13. External benchmark availability

        'external_benchmarks', jsonb_build_object(
            'enabled', false,
            'status', 'not_enabled',
            'minimum_distinct_contributors', 5,
            'reason',
                'External benchmarking requires privacy review'
        ),

        -- 14. Metric-based recommendations

        'recommendations', (

            SELECT coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'code', r.code,
                        'priority', r.priority,
                        'title', r.title,
                        'description', r.description,
                        'affected_count', r.affected_count
                    )
                    ORDER BY r.sort_order
                ),
                '[]'::jsonb
            )
            FROM metrics m
            CROSS JOIN LATERAL (

                VALUES

                (
                    1,
                    'critical_risk_review',
                    'high',
                    'Review critical risk signals',
                    'Review recorded critical risks and confirm mitigation responsibilities.',
                    m.critical_risks,
                    m.critical_risks > 0
                ),

                (
                    2,
                    'overdue_actions',
                    'high',
                    'Address overdue actions',
                    'Review overdue actions and agree revised delivery commitments.',
                    m.overdue_actions,
                    m.overdue_actions > 0
                ),

                (
                    3,
                    'unassigned_actions',
                    'high',
                    'Strengthen action accountability',
                    'Assign responsible owners to outstanding actions.',
                    m.unassigned_actions,
                    m.unassigned_actions > 0
                ),

                (
                    4,
                    'operational_readiness',
                    'high',
                    'Review operational readiness',
                    'Examine execution plans, dependencies, resources and readiness assumptions.',
                    NULL::bigint,
                    m.average_operational_score < 40
                ),

                (
                    5,
                    'bias_review',
                    'medium',
                    'Review flagged cognitive biases',
                    'Challenge assumptions and consider alternative evidence before authorization.',
                    m.decisions_with_biases,
                    m.decisions_with_biases > 0
                ),

                (
                    6,
                    'outcome_tracking',
                    'medium',
                    'Record action outcomes',
                    'Capture outcomes for completed actions to improve organizational learning.',
                    m.completed_without_outcome,
                    m.completed_without_outcome > 0
                ),

                (
                    7,
                    'synthesis_coverage',
                    'medium',
                    'Improve intelligence coverage',
                    'Generate decision assessments for eligible decisions without synthesis.',
                    m.total_decisions
                        - m.synthesized_decisions,
                    m.total_decisions
                        > m.synthesized_decisions
                ),

                (
                    8,
                    'agent_conflict_review',
                    'medium',
                    'Review high-tension disagreements',
                    'Examine significant agent disagreements and document how material objections were addressed.',
                    m.high_tension_conflicts,
                    m.high_tension_conflicts > 0
                )

            ) AS r(
                sort_order,
                code,
                priority,
                title,
                description,
                affected_count,
                applicable
            )
            WHERE r.applicable IS TRUE

        )

    )
    INTO v_result;

    RETURN v_result;

END;
$function$


-- ===== get_organization_role(org_id uuid, uid uuid) =====
CREATE OR REPLACE FUNCTION public.get_organization_role(org_id uuid, uid uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
SELECT om.role FROM organization_members om
WHERE om.organization_id = org_id AND om.user_id = uid
AND (
auth.uid() IS NULL
OR uid = auth.uid()
OR EXISTS (
SELECT 1 FROM organization_members c
WHERE c.organization_id = org_id AND c.user_id = auth.uid()
)
)
LIMIT 1;
$function$


-- ===== remove_organization_member(p_organization_id uuid, p_user_id uuid) =====
CREATE OR REPLACE FUNCTION public.remove_organization_member(p_organization_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_target_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF get_organization_role(p_organization_id, v_uid) != 'owner' THEN
    RAISE EXCEPTION 'Only the organization owner can remove members';
  END IF;

  SELECT role INTO v_target_role
  FROM organization_members
  WHERE organization_id = p_organization_id AND user_id = p_user_id;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Cannot remove the organization owner';
  END IF;

  DELETE FROM organization_members
  WHERE organization_id = p_organization_id AND user_id = p_user_id;
END;
$function$


-- ===== set_workspace_organization(p_workspace_id uuid, p_organization_id uuid) =====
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
$function$


-- ===== update_organization_member_role(p_organization_id uuid, p_user_id uuid, p_new_role text) =====
CREATE OR REPLACE FUNCTION public.update_organization_member_role(p_organization_id uuid, p_user_id uuid, p_new_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_target_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF get_organization_role(p_organization_id, v_uid) != 'owner' THEN
    RAISE EXCEPTION 'Only the organization owner can change member roles';
  END IF;

  IF p_new_role NOT IN ('admin', 'member') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  SELECT role INTO v_target_role
  FROM organization_members
  WHERE organization_id = p_organization_id AND user_id = p_user_id;

  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Member not found';
  END IF;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Cannot change the role of the organization owner';
  END IF;

  UPDATE organization_members
  SET role = p_new_role
  WHERE organization_id = p_organization_id AND user_id = p_user_id;
END;
$function$


