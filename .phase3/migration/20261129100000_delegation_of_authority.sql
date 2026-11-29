/*
# Delegation of Authority (Phase 3)

1. Summary
   Adds organization-scoped authority grants so organizations can define who is
   authorized to approve particular decisions (category, financial ceiling,
   validity period), and integrates authority verification into the existing
   governance policy engine and approval RPCs.

2. New table: `organization_authority_grants`
   - `id` uuid PK
   - `organization_id` uuid NOT NULL — scoped to one organization
   - `grantee_user_id` uuid NOT NULL — the authorized member
   - `authority_title` text NOT NULL — configurable title (e.g. "Treasurer",
     "Procurement Officer"); no hardcoded corporate roles
   - `scope` text NOT NULL DEFAULT 'all' CHECK in ('financial','non_financial','all')
   - `applicable_categories` text[] NOT NULL DEFAULT '{}' — empty = all categories
   - `financial_limit` numeric NULL — optional financial authorization ceiling
   - `financial_currency` text NULL — required when financial_limit set
   - `valid_from` timestamptz NOT NULL DEFAULT now()
   - `valid_until` timestamptz NULL — optional expiry
   - `status` text NOT NULL DEFAULT 'active' CHECK in ('active','revoked')
   - `granted_by` uuid NOT NULL DEFAULT auth.uid()
   - `revoked_by` uuid NULL, `revocation_reason` text NULL
   - `created_at`/`updated_at` timestamptz NOT NULL DEFAULT now() (server-controlled)
   - CHECK: financial_limit NOT NULL implies financial_currency NOT NULL
   - CHECK: grantee must differ from nothing at table level (self-approval is
     enforced at verification time against the decision submitter)

3. Policy extension: `decision_governance_policies`
   - New column `require_institutional_authority boolean NOT NULL DEFAULT false`
     — when true, every independent approver of a governed decision must hold a
     valid authority grant covering the decision's category and financial total.
   - `require_institutional_authority` participates in the existing version
     snapshot trigger, so bound cycles keep the value they started with.

4. New table: `decision_authority_verifications`
   - Immutable, server-written verification records attached to approval cycles:
     workspace_id, approval_cycle, approver_user_id, grant_id, policy_id,
     policy_version_number, decision financial total + currency (evaluated at
     verification), verification outcome, verified_by (server actor), created_at.
   - Written only by SECURITY DEFINER functions; clients have SELECT only.

5. Security
   - RLS enabled on both tables, deny by default.
   - `organization_authority_grants`: SELECT for org members; INSERT/UPDATE for
     org owners only (grants administration is owner-only per the brief);
     no DELETE (history preservation — revoke instead).
   - `decision_authority_verifications`: SELECT for org members; no client writes.
   - Helper `public.verify_authority_grant(p_org, p_user, p_category, p_amount, p_currency, p_policy_name)`
     returns jsonb (valid boolean + reason) and is used by the evaluator/RPCs.
   - Evaluator + submit/approve/sign-off RPCs extended (in the follow-up
     function-replacement migration) to verify authority per §3/§4 of the brief.

6. Notes
   - No currency conversion is ever performed; the grant currency must equal the
     decision's commitment currency, else a blocker is raised.
   - Multiple grants never combine: the highest single valid grant must cover
     the amount on its own.
   - Revocation is an UPDATE of status + revoked_by/reason, never a DELETE.
*/

-- 1. Authority grants table
CREATE TABLE IF NOT EXISTS public.organization_authority_grants (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
grantee_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
authority_title text NOT NULL CHECK (length(btrim(authority_title)) BETWEEN 1 AND 120),
scope text NOT NULL DEFAULT 'all' CHECK (scope IN ('financial','non_financial','all')),
applicable_categories text[] NOT NULL DEFAULT '{}',
financial_limit numeric CHECK (financial_limit IS NULL OR financial_limit >= 0),
financial_currency text CHECK (financial_currency IS NULL OR length(btrim(financial_currency)) = 3),
valid_from timestamptz NOT NULL DEFAULT now(),
valid_until timestamptz,
status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
granted_by uuid NOT NULL DEFAULT auth.uid(),
revoked_by uuid,
revocation_reason text,
created_at timestamptz NOT NULL DEFAULT now(),
updated_at timestamptz NOT NULL DEFAULT now(),
CONSTRAINT authority_grant_financial_currency CHECK (
financial_limit IS NULL OR financial_currency IS NOT NULL
),
CONSTRAINT authority_grant_validity_window CHECK (
valid_until IS NULL OR valid_until > valid_from
),
CONSTRAINT authority_grant_revoked_fields CHECK (
status = 'active' OR (revoked_by IS NOT NULL AND revocation_reason IS NOT NULL)
)
);

CREATE INDEX IF NOT EXISTS idx_authority_grants_org_grantee
ON public.organization_authority_grants (organization_id, grantee_user_id)
WHERE status = 'active';

-- 2. Policy extension
ALTER TABLE public.decision_governance_policies
ADD COLUMN IF NOT EXISTS require_institutional_authority boolean NOT NULL DEFAULT false;

-- 3. Verification records (server-written only)
CREATE TABLE IF NOT EXISTS public.decision_authority_verifications (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
approval_cycle integer NOT NULL,
approver_user_id uuid NOT NULL,
grant_id uuid NOT NULL REFERENCES public.organization_authority_grants(id) ON DELETE RESTRICT,
policy_id uuid NOT NULL,
policy_version_number integer NOT NULL,
decision_amount numeric,
decision_currency text,
outcome text NOT NULL CHECK (outcome IN ('verified','failed')),
verified_by uuid,
created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_authority_verifications_cycle
ON public.decision_authority_verifications (workspace_id, approval_cycle);

-- 4. RLS: deny by default
ALTER TABLE public.organization_authority_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_authority_verifications ENABLE ROW LEVEL SECURITY;

-- Authority grants: org members read; org owners administer; no DELETE.
DROP POLICY IF EXISTS "authority_grants_select_org_member" ON public.organization_authority_grants;
CREATE POLICY "authority_grants_select_org_member"
ON public.organization_authority_grants FOR SELECT
TO authenticated
USING (public.get_organization_role(organization_id, auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "authority_grants_insert_org_owner" ON public.organization_authority_grants;
CREATE POLICY "authority_grants_insert_org_owner"
ON public.organization_authority_grants FOR INSERT
TO authenticated
WITH CHECK (
public.get_organization_role(organization_id, auth.uid()) = 'owner'
AND granted_by = auth.uid()
);

DROP POLICY IF EXISTS "authority_grants_update_org_owner" ON public.organization_authority_grants;
CREATE POLICY "authority_grants_update_org_owner"
ON public.organization_authority_grants FOR UPDATE
TO authenticated
USING (public.get_organization_role(organization_id, auth.uid()) = 'owner')
WITH CHECK (
public.get_organization_role(organization_id, auth.uid()) = 'owner'
-- Immutable fields must not change on update:
id = id
AND organization_id = organization_id
AND grantee_user_id = grantee_user_id
AND granted_by = granted_by
AND created_at = created_at
);

-- No DELETE policy: revocation is an UPDATE (history preservation).

-- Verifications: org members read; no client writes at all.
DROP POLICY IF EXISTS "authority_verifications_select_org_member" ON public.decision_authority_verifications;
CREATE POLICY "authority_verifications_select_org_member"
ON public.decision_authority_verifications FOR SELECT
TO authenticated
USING (
EXISTS (
SELECT 1 FROM public.workspaces w
WHERE w.id = workspace_id
AND public.get_organization_role(w.organization_id, auth.uid()) IS NOT NULL
)
);

-- 5. Grants
GRANT SELECT ON public.organization_authority_grants TO authenticated, service_role;
GRANT INSERT, UPDATE ON public.organization_authority_grants TO authenticated;
GRANT SELECT ON public.decision_authority_verifications TO authenticated, service_role;

-- Column-restricted UPDATE: only administration fields may change. Revocation
-- fields (status, revoked_by, revocation_reason) are intentionally NOT client-
-- writable: revocation goes through revoke_authority_grant(), which derives the
-- actor from auth.uid() server-side.
REVOKE UPDATE ON public.organization_authority_grants FROM authenticated;
GRANT UPDATE (authority_title, scope, applicable_categories, financial_limit,
financial_currency, valid_from, valid_until, updated_at)
ON public.organization_authority_grants TO authenticated;

-- 6. Helper: authority verification used by the evaluator and RPCs.
-- Returns jsonb: {valid boolean, reason_code text, message text, grant_id uuid}.
CREATE OR REPLACE FUNCTION public.verify_authority_grant(
p_organization_id uuid,
p_user_id uuid,
p_category text,
p_amount numeric,
p_currency text,
p_require_financial boolean
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
v_grant record;
v_scope_ok boolean;
v_category_ok boolean;
v_amount numeric := p_amount;
v_grant_currency text;
BEGIN
IF p_organization_id IS NULL OR p_user_id IS NULL THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_INPUT_INVALID',
'message', 'Authority verification requires an organization and a user.');
END IF;

SELECT * INTO v_grant
FROM public.organization_authority_grants g
WHERE g.organization_id = p_organization_id
AND g.grantee_user_id = p_user_id
AND g.status = 'active'
AND g.valid_from <= now()
AND (g.valid_until IS NULL OR g.valid_until > now())
ORDER BY
-- Highest single covering grant wins; grants never combine.
CASE WHEN g.financial_limit IS NULL THEN 1 ELSE 0 END,
g.financial_limit DESC NULLS LAST,
g.valid_until ASC NULLS LAST
LIMIT 1;

IF NOT FOUND THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_MISSING',
'message', 'No valid authority grant covers this decision for this approver.');
END IF;

-- Scope check
v_scope_ok := v_grant.scope = 'all'
OR (p_require_financial AND v_grant.scope = 'financial')
OR (NOT p_require_financial AND v_grant.scope = 'non_financial');
IF NOT v_scope_ok THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_SCOPE_MISMATCH',
'message', format('The authority grant "%s" covers %s decisions only.',
v_grant.authority_title,
CASE v_grant.scope WHEN 'financial' THEN 'financial' WHEN 'non_financial' THEN 'non-financial' ELSE 'all' END));
END IF;

-- Category check (empty array = all categories)
v_category_ok := cardinality(v_grant.applicable_categories) = 0
OR p_category = ANY (v_grant.applicable_categories);
IF NOT v_category_ok THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_CATEGORY_MISMATCH',
'message', format('The authority grant "%s" does not cover the "%s" decision category.',
v_grant.authority_title, coalesce(p_category, 'unspecified')));
END IF;

-- Financial ceiling: single grant must cover the amount on its own.
IF v_grant.financial_limit IS NOT NULL THEN
IF p_currency IS NULL OR upper(btrim(p_currency)) <> upper(btrim(v_grant.financial_currency)) THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_CURRENCY_MISMATCH',
'message', format('The authority grant "%s" has a limit in %s, but the decision currency differs. Currencies are never converted automatically.',
v_grant.authority_title, v_grant.financial_currency));
END IF;
IF v_amount IS NULL THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_AMOUNT_MISSING',
'message', format('The authority grant "%s" has a financial limit but the decision amount could not be determined.', v_grant.authority_title));
END IF;
IF v_amount > v_grant.financial_limit THEN
RETURN jsonb_build_object('valid', false, 'reason_code', 'AUTHORITY_LIMIT_EXCEEDED',
'message', format('The decision amount %s %s exceeds the authority limit of %s %s on grant "%s". Multiple grants cannot be combined.',
v_amount, p_currency, v_grant.financial_limit, v_grant.financial_currency, v_grant.authority_title));
END IF;
END IF;

RETURN jsonb_build_object('valid', true, 'reason_code', NULL, 'message', NULL,
'grant_id', v_grant.id,
'grant_title', v_grant.authority_title,
'grant_limit', v_grant.financial_limit,
'grant_currency', v_grant.financial_currency);
END;
$function$;

-- Internal helper only: it returns grant titles, limits and currencies, so it
-- must not be callable by clients (cross-tenant probing). The approval RPCs
-- invoke it as SECURITY DEFINER (function owner), which needs no client grant.
REVOKE EXECUTE ON FUNCTION public.verify_authority_grant(uuid, uuid, text, numeric, text, boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_authority_grant(uuid, uuid, text, numeric, text, boolean)
TO service_role;

-- 7. Server-side revocation RPC.
-- The revoking actor is ALWAYS auth.uid(); clients cannot supply identity.
-- Caller must be an owner of the grant's organization. Revocation is a single
-- atomic UPDATE under a row lock (FOR UPDATE), so a concurrent authority
-- verification either completes against the active grant or sees the revoked
-- one; any later check (including final-authorization re-verification) only
-- accepts status = 'active'. History is preserved: UPDATE, never DELETE.
CREATE OR REPLACE FUNCTION public.revoke_authority_grant(
p_grant_id uuid,
p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
v_grant public.organization_authority_grants;
BEGIN
IF p_grant_id IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
RAISE EXCEPTION 'A revocation reason is required.';
END IF;

SELECT * INTO v_grant
FROM public.organization_authority_grants g
WHERE g.id = p_grant_id
FOR UPDATE;

IF NOT FOUND THEN
RAISE EXCEPTION 'Authority grant not found.';
END IF;

IF public.get_organization_role(v_grant.organization_id, auth.uid()) IS DISTINCT FROM 'owner' THEN
RAISE EXCEPTION 'Only an organization owner can revoke an authority grant.';
END IF;

IF v_grant.status = 'revoked' THEN
RAISE EXCEPTION 'This authority grant has already been revoked.';
END IF;

UPDATE public.organization_authority_grants g
SET status = 'revoked',
revoked_by = auth.uid(),
revocation_reason = btrim(p_reason),
updated_at = now()
WHERE g.id = v_grant.id;

RETURN jsonb_build_object('revoked', true, 'grant_id', v_grant.id,
'revoked_by', auth.uid(), 'revoked_at', now());
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.revoke_authority_grant(uuid, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_authority_grant(uuid, text)
TO authenticated;
