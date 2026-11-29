/*
# Decision governance policy infrastructure (Phase 2, task 2)

## 1. Purpose
Introduces org-scoped, versioned, deterministic decision governance
policies: the minimum infrastructure for the Poddle AI Decision Policy
Engine MVP. No existing table, RPC, or policy is altered.

## 2. New tables
- `decision_governance_policies` — one row per policy per organization.
  Fields: name, description, organization_id, is_active,
  applicable_categories (text[]; empty = all categories),
  financial_threshold + financial_currency (optional; ISO 4217),
  risk_classification (optional; low/medium/high/critical; evaluated
  only where reliable structured risk data exists
  — workspace_synthesis.risk_signals is the canonical source),
  min_independent_approvers, designated_authorities (uuid[] of org
  members), require_accountable_owner, require_supporting_evidence,
  require_outcome_commitments, require_risk_assessment, version_number,
  created_by, updated_by, created_at, updated_at, activated_at.
- `decision_governance_policy_versions` — immutable snapshots of every
  policy version (snapshot jsonb). Written only by triggers; clients
  have SELECT only.
- `decision_policy_evaluations` — server-generated deterministic
  evaluation results per decision/cycle. Written only by security
  definer enforcement functions; clients have SELECT only.
- `decision_policy_cycle_bindings` — binds a policy version + evaluation
  to an approval cycle. Written only by enforcement functions; clients
  have SELECT only.
- `decision_governance_policy_audit` — trusted server-generated audit
  records for policy create/modify/activate/deactivate/delete. Written
  only by triggers; clients have SELECT only.

## 3. Deterministic evaluation sources (no duplicate systems)
Financial requirements read `decision_financial_commitments`
(amount numeric, currency text); evidence reads `decision_claims` /
`decision_evidence_files`; ownership reads `domain_owners`; outcome
commitments read `decision_outcome_plans`; risk reads
`workspace_synthesis.risk_signals`.

## 4. Security
- RLS enabled on all five tables, deny by default.
- Policies: SELECT for org members; INSERT/UPDATE/DELETE restricted to
  organization owners via the disclosure-restricted
  `get_organization_role` helper.
- Versions / evaluations / bindings / audit: SELECT for org members;
  no client write grants — rows are written only by triggers and
  security definer enforcement functions, so they cannot be fabricated.
- Triggers validate at write time: ISO currency format when a threshold
  is set, designated authorities must be members of the same
  organization, organization_id cannot be changed after creation.
- Material changes (categories, threshold, currency, risk
  classification, approver minimums, authorities, requirement flags)
  automatically create a new immutable version snapshot; cosmetic edits
  (name, description) do not.
- Every create/modify/activate/deactivate/delete writes an audit record
  with the acting user (auth.uid()) captured server-side.

## 5. Notes
1. Idempotent: CREATE TABLE IF NOT EXISTS, DROP POLICY IF EXISTS,
   DROP TRIGGER IF EXISTS; safe to re-run and valid on fresh databases.
2. Backward compatible: with no active policies, no behavior changes.
3. Personal workspaces (no organization) are never in scope of policies.
*/

-- ------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.decision_governance_policies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    is_active boolean NOT NULL DEFAULT false,
    applicable_categories text[] NOT NULL DEFAULT '{}',
    financial_threshold numeric,
    financial_currency text,
    risk_classification text CHECK (risk_classification IN ('low','medium','high','critical')),
    min_independent_approvers integer NOT NULL DEFAULT 0 CHECK (min_independent_approvers >= 0),
    designated_authorities uuid[] NOT NULL DEFAULT '{}',
    require_accountable_owner boolean NOT NULL DEFAULT false,
    require_supporting_evidence boolean NOT NULL DEFAULT false,
    require_outcome_commitments boolean NOT NULL DEFAULT false,
    require_risk_assessment boolean NOT NULL DEFAULT false,
    version_number integer NOT NULL DEFAULT 1,
    created_by uuid NOT NULL DEFAULT auth.uid(),
    updated_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    activated_at timestamptz,
    UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS public.decision_governance_policy_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_id uuid NOT NULL REFERENCES public.decision_governance_policies(id) ON DELETE CASCADE,
    version_number integer NOT NULL,
    snapshot jsonb NOT NULL,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (policy_id, version_number)
);

CREATE TABLE IF NOT EXISTS public.decision_policy_evaluations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    approval_cycle integer NOT NULL,
    policy_id uuid NOT NULL,
    policy_version_number integer NOT NULL,
    result jsonb NOT NULL,
    all_satisfied boolean NOT NULL,
    evaluated_by uuid NOT NULL DEFAULT auth.uid(),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.decision_policy_cycle_bindings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    approval_cycle integer NOT NULL,
    policy_id uuid NOT NULL,
    policy_version_number integer NOT NULL,
    evaluation_id uuid NOT NULL REFERENCES public.decision_policy_evaluations(id) ON DELETE CASCADE,
    bound_by uuid NOT NULL DEFAULT auth.uid(),
    bound_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, approval_cycle, policy_id)
);

CREATE TABLE IF NOT EXISTS public.decision_governance_policy_audit (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    policy_name text NOT NULL,
    action text NOT NULL CHECK (action IN ('created','modified','activated','deactivated','deleted')),
    version_number integer NOT NULL,
    details jsonb NOT NULL DEFAULT '{}',
    actor_user_id uuid,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dgp_org_active
    ON public.decision_governance_policies (organization_id)
    WHERE is_active;

CREATE INDEX IF NOT EXISTS idx_dgpv_policy
    ON public.decision_governance_policy_versions (policy_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_dpe_workspace_cycle
    ON public.decision_policy_evaluations (workspace_id, approval_cycle DESC);

CREATE INDEX IF NOT EXISTS idx_dpcb_workspace_cycle
    ON public.decision_policy_cycle_bindings (workspace_id, approval_cycle);

CREATE INDEX IF NOT EXISTS idx_dgpa_org
    ON public.decision_governance_policy_audit (organization_id, created_at DESC);

-- ------------------------------------------------------------------
-- 2. RLS
-- ------------------------------------------------------------------

ALTER TABLE public.decision_governance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_governance_policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_policy_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_policy_cycle_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_governance_policy_audit ENABLE ROW LEVEL SECURITY;

-- Policies: readable by org members, writable only by org owners.

DROP POLICY IF EXISTS "dgp_select_org_member" ON public.decision_governance_policies;
CREATE POLICY "dgp_select_org_member"
ON public.decision_governance_policies FOR SELECT
TO authenticated
USING (public.get_organization_role(organization_id, auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "dgp_insert_org_owner" ON public.decision_governance_policies;
CREATE POLICY "dgp_insert_org_owner"
ON public.decision_governance_policies FOR INSERT
TO authenticated
WITH CHECK (public.get_organization_role(organization_id, auth.uid()) = 'owner');

DROP POLICY IF EXISTS "dgp_update_org_owner" ON public.decision_governance_policies;
CREATE POLICY "dgp_update_org_owner"
ON public.decision_governance_policies FOR UPDATE
TO authenticated
USING (public.get_organization_role(organization_id, auth.uid()) = 'owner')
WITH CHECK (public.get_organization_role(organization_id, auth.uid()) = 'owner');

DROP POLICY IF EXISTS "dgp_delete_org_owner" ON public.decision_governance_policies;
CREATE POLICY "dgp_delete_org_owner"
ON public.decision_governance_policies FOR DELETE
TO authenticated
USING (public.get_organization_role(organization_id, auth.uid()) = 'owner');

-- Immutability of versions, evaluations, bindings and audit records:
-- clients may read (where they can see the org/workspace), never write.

DROP POLICY IF EXISTS "dgpv_select_org_member" ON public.decision_governance_policy_versions;
CREATE POLICY "dgpv_select_org_member"
ON public.decision_governance_policy_versions FOR SELECT
TO authenticated
USING (public.get_organization_role(
    (SELECT organization_id FROM public.decision_governance_policies p WHERE p.id = policy_id),
    auth.uid()
) IS NOT NULL);

DROP POLICY IF EXISTS "dpe_select_org_member" ON public.decision_policy_evaluations;
CREATE POLICY "dpe_select_org_member"
ON public.decision_policy_evaluations FOR SELECT
TO authenticated
USING (public.get_organization_role(
    (SELECT organization_id FROM public.workspaces w WHERE w.id = workspace_id),
    auth.uid()
) IS NOT NULL);

DROP POLICY IF EXISTS "dpcb_select_org_member" ON public.decision_policy_cycle_bindings;
CREATE POLICY "dpcb_select_org_member"
ON public.decision_policy_cycle_bindings FOR SELECT
TO authenticated
USING (public.get_organization_role(
    (SELECT organization_id FROM public.workspaces w WHERE w.id = workspace_id),
    auth.uid()
) IS NOT NULL);

DROP POLICY IF EXISTS "dgpa_select_org_member" ON public.decision_governance_policy_audit;
CREATE POLICY "dgpa_select_org_member"
ON public.decision_governance_policy_audit FOR SELECT
TO authenticated
USING (public.get_organization_role(organization_id, auth.uid()) IS NOT NULL);

-- ------------------------------------------------------------------
-- 3. Grants (minimum verbs; RLS still applies)
-- ------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON public.decision_governance_policies TO authenticated;
GRANT SELECT ON public.decision_governance_policy_versions TO authenticated;
GRANT SELECT ON public.decision_policy_evaluations TO authenticated;
GRANT SELECT ON public.decision_policy_cycle_bindings TO authenticated;
GRANT SELECT ON public.decision_governance_policy_audit TO authenticated;

-- ------------------------------------------------------------------
-- 4. Write-time validation trigger (definer: reads organization_members
--    regardless of caller-scoped RLS)
-- ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_validate_governance_policy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_bad uuid;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
        RAISE EXCEPTION 'organization_id cannot be changed'
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.financial_threshold IS NOT NULL THEN
        IF NEW.financial_currency IS NULL
           OR NEW.financial_currency !~ '^[A-Z]{3}$' THEN
            RAISE EXCEPTION 'financial_currency must be a 3-letter ISO 4217 code when financial_threshold is set'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF NEW.financial_currency IS NOT NULL AND NEW.financial_threshold IS NULL THEN
        RAISE EXCEPTION 'financial_threshold is required when financial_currency is set'
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.min_independent_approvers > 0 OR array_length(NEW.designated_authorities, 1) > 0 THEN
        SELECT a INTO v_bad
        FROM unnest(NEW.designated_authorities) AS a
        WHERE NOT EXISTS (
            SELECT 1 FROM public.organization_members om
            WHERE om.organization_id = NEW.organization_id
              AND om.user_id = a
        )
        LIMIT 1;

        IF v_bad IS NOT NULL THEN
            RAISE EXCEPTION 'designated authority % is not a member of the organization', v_bad
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        NEW.updated_at := now();
        NEW.updated_by := auth.uid();

        IF NOT OLD.is_active AND NEW.is_active THEN
            NEW.activated_at := now();
        ELSIF OLD.is_active AND NOT NEW.is_active THEN
            NEW.activated_at := NEW.activated_at;
        END IF;

        IF (NEW.applicable_categories IS DISTINCT FROM OLD.applicable_categories)
           OR (NEW.financial_threshold IS DISTINCT FROM OLD.financial_threshold)
           OR (NEW.financial_currency IS DISTINCT FROM OLD.financial_currency)
           OR (NEW.risk_classification IS DISTINCT FROM OLD.risk_classification)
           OR (NEW.min_independent_approvers IS DISTINCT FROM OLD.min_independent_approvers)
           OR (NEW.designated_authorities IS DISTINCT FROM OLD.designated_authorities)
           OR (NEW.require_accountable_owner IS DISTINCT FROM OLD.require_accountable_owner)
           OR (NEW.require_supporting_evidence IS DISTINCT FROM OLD.require_supporting_evidence)
           OR (NEW.require_outcome_commitments IS DISTINCT FROM OLD.require_outcome_commitments)
           OR (NEW.require_risk_assessment IS DISTINCT FROM OLD.require_risk_assessment) THEN
            NEW.version_number := OLD.version_number + 1;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validate_governance_policy ON public.decision_governance_policies;
CREATE TRIGGER trg_validate_governance_policy
BEFORE INSERT OR UPDATE ON public.decision_governance_policies
FOR EACH ROW EXECUTE FUNCTION public.trg_validate_governance_policy();

-- ------------------------------------------------------------------
-- 5. Version snapshot + audit trigger (definer; runs after validation)
-- ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_snapshot_governance_policy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_action text;
    v_details jsonb;
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.decision_governance_policy_versions
            (policy_id, version_number, snapshot, created_by)
        VALUES
            (NEW.id, NEW.version_number, to_jsonb(NEW), auth.uid());

        v_action := 'created';
        v_details := jsonb_build_object('version_number', NEW.version_number, 'is_active', NEW.is_active);
        IF NEW.is_active THEN
            INSERT INTO public.decision_governance_policy_audit
                (organization_id, policy_id, policy_name, action, version_number, details, actor_user_id)
            VALUES
                (NEW.organization_id, NEW.id, NEW.name, 'activated', NEW.version_number,
                 jsonb_build_object('version_number', NEW.version_number), auth.uid());
        END IF;

    ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.version_number IS DISTINCT FROM OLD.version_number THEN
            INSERT INTO public.decision_governance_policy_versions
                (policy_id, version_number, snapshot, created_by)
            VALUES
                (NEW.id, NEW.version_number, to_jsonb(NEW), auth.uid());
        END IF;

        IF OLD.is_active AND NOT NEW.is_active THEN
            v_action := 'deactivated';
        ELSIF NOT OLD.is_active AND NEW.is_active THEN
            v_action := 'activated';
        ELSIF NEW.version_number IS DISTINCT FROM OLD.version_number THEN
            v_action := 'modified';
        END IF;

        v_details := jsonb_build_object(
            'version_number', NEW.version_number,
            'previous_version_number', OLD.version_number
        );

    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO public.decision_governance_policy_audit
            (organization_id, policy_id, policy_name, action, version_number, details, actor_user_id)
        VALUES
            (OLD.organization_id, OLD.id, OLD.name, 'deleted', OLD.version_number,
             jsonb_build_object('last_version_number', OLD.version_number), auth.uid());
        RETURN OLD;
    END IF;

    IF v_action IS NOT NULL THEN
        INSERT INTO public.decision_governance_policy_audit
            (organization_id, policy_id, policy_name, action, version_number, details, actor_user_id)
        VALUES
            (NEW.organization_id, NEW.id, NEW.name, v_action, NEW.version_number, v_details, auth.uid());
    END IF;

    RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_snapshot_governance_policy ON public.decision_governance_policies;
CREATE TRIGGER trg_snapshot_governance_policy
AFTER INSERT OR UPDATE OR DELETE ON public.decision_governance_policies
FOR EACH ROW EXECUTE FUNCTION public.trg_snapshot_governance_policy();

-- ------------------------------------------------------------------
-- 6. Belt-and-braces immutability on version snapshots
-- ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_protect_policy_versions()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
    RAISE EXCEPTION 'policy versions are immutable'
        USING ERRCODE = 'check_violation';
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_policy_versions ON public.decision_governance_policy_versions;
CREATE TRIGGER trg_protect_policy_versions
BEFORE UPDATE OR DELETE ON public.decision_governance_policy_versions
FOR EACH ROW EXECUTE FUNCTION public.trg_protect_policy_versions();
