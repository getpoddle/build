/*
# Reconcile organization governance dashboard RPC (Phase 2, task 1a)

Captures the previously untracked `get_organization_governance_dashboard`
function verbatim from the live database so fresh database rebuilds match
production. STABLE SECURITY DEFINER, search_path ''; owner/admin membership
verified inside the function. Idempotent: CREATE OR REPLACE keeps the
signature stable. Grants match live posture: authenticated + service_role,
revoked from PUBLIC/anon. No tables, policies, or data are modified.
*/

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
                jsonb_agg(to_jsonb(x)),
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
$function$;

REVOKE EXECUTE ON FUNCTION public.get_organization_governance_dashboard(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_organization_governance_dashboard(uuid, timestamptz, timestamptz) TO authenticated, service_role;
