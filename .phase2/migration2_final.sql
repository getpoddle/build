/*
# Reconcile organization pattern intelligence RPC (Phase 2, task 1)

## 1. Why this migration exists
Phase 1 reconciled the organization governance layer but left two large
analytics reporting functions untracked in migration history. The first
(`get_organization_governance_dashboard`) was captured in migration
20261129010000. This migration captures the second:
`get_organization_pattern_intelligence`.

## 2. Function captured (definition identical to the live database)
- `get_organization_pattern_intelligence(p_organization_id uuid,
  p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
  RETURNS jsonb` — pattern intelligence reporting: bias fingerprint,
  decision styles, risk intelligence, agent alignment, consensus,
  blind spots, action track record, decision velocity, confidence
  trajectory, recurring themes, internal benchmarks, external benchmark
  availability and metric-based recommendations.
  STABLE SECURITY DEFINER, search_path '', organization owner/admin
  access enforced inside the function body.

## 3. Security
- Keeps the live EXECUTE posture: revoked from PUBLIC and anon, granted
  to authenticated and service_role.
- No tables, policies, or grants change. No data is modified.

## 4. Notes
1. Idempotent: CREATE OR REPLACE keeps the signature stable; safe to
   re-run and valid on fresh databases (all referenced tables are
   created by earlier migrations in this repository).
2. The function verifies organization owner/admin membership
   server-side before returning data; existing callers are unaffected.
*/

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
$function$;

REVOKE EXECUTE ON FUNCTION public.get_organization_pattern_intelligence(uuid, timestamp with time zone, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_organization_pattern_intelligence(uuid, timestamp with time zone, timestamp with time zone) TO authenticated, service_role;
