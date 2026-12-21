ALTER TABLE public.workspaces ADD COLUMN decision_category text, ADD COLUMN decision_status text;
ALTER TABLE public.decision_claims ADD COLUMN evidence_classification text, ADD COLUMN verification_method text, ADD COLUMN last_reviewed_at timestamptz;
ALTER TABLE public.decision_owner_signoffs ADD COLUMN signed_by_name text, ADD COLUMN signed_by_role text;
CREATE TABLE public.decision_lifecycles(workspace_id uuid PRIMARY KEY,status text,submitted_at timestamptz,decided_at timestamptz,revision_count integer,approval_cycle integer,current_version_id uuid,bound_content_hash text);
CREATE TABLE public.decision_policy_evaluations(id uuid PRIMARY KEY,workspace_id uuid,approval_cycle integer,policy_id uuid,policy_version_number integer,all_satisfied boolean,created_at timestamptz);
CREATE TABLE public.decision_financial_commitments(id uuid PRIMARY KEY,workspace_id uuid,description text,amount numeric,currency text,created_at timestamptz);
CREATE TABLE public.decision_outcome_metrics(id uuid PRIMARY KEY,workspace_id uuid,name text,category text,unit text,baseline_value numeric,target_value numeric,target_min numeric,target_max numeric,target_date date,retired_at timestamptz);
CREATE TABLE public.decision_outcome_measurements(id uuid PRIMARY KEY,workspace_id uuid,metric_id uuid,version_id uuid NOT NULL,metric_snapshot jsonb NOT NULL,actual_value numeric,actual_text text,milestone_completed boolean,measured_at timestamptz);
CREATE TABLE public.decision_outcome_reviews(id uuid PRIMARY KEY,workspace_id uuid,version_id uuid NOT NULL,overall_assessment text,executive_summary text,lessons_learned text,assumptions_validated text,assumptions_invalidated text,corrective_actions text,reviewed_at timestamptz);
CREATE TABLE public.workspace_decision_links(id uuid PRIMARY KEY,workspace_id uuid,linked_workspace_id uuid,relationship_type text,created_at timestamptz);
CREATE TABLE public.decision_governance_policies(id uuid PRIMARY KEY,organization_id uuid,name text,is_active boolean,applicable_categories text[],financial_threshold numeric,financial_currency text,risk_classification text,min_independent_approvers integer,require_accountable_owner boolean,require_supporting_evidence boolean,require_outcome_commitments boolean,require_risk_assessment boolean,version_number integer);
GRANT SELECT ON public.decision_lifecycles,public.decision_policy_evaluations,public.decision_financial_commitments,public.decision_outcome_metrics,public.decision_outcome_measurements,public.decision_outcome_reviews,public.workspace_decision_links,public.decision_governance_policies TO service_role;

CREATE TABLE public.workspace_synthesis(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid,cognitive_bias_flags jsonb,risk_signals jsonb,decision_health_score integer,generated_at timestamptz DEFAULT now());
GRANT SELECT ON public.workspace_synthesis TO service_role;

-- Fixture-only material content represents the native app's current fingerprint input.
ALTER TABLE public.decision_versions ADD COLUMN content jsonb;
ALTER TABLE public.workspaces ADD COLUMN fixture_material_content jsonb;
CREATE FUNCTION public.decision_material_hash(p_workspace_id uuid) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT encode(sha256(convert_to(fixture_material_content::text,'UTF8')),'hex') FROM public.workspaces WHERE id=p_workspace_id;
$$;
