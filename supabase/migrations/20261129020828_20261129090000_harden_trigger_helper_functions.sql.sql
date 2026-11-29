/*
# Harden trigger helper functions (Phase 6 security hardening)

1. Purpose
   Supabase grants EXECUTE to PUBLIC on every function by default, so the two
   SECURITY DEFINER trigger helpers on decision_governance_policies were
   callable through the Data API even though they are only meant to run as
   triggers. Trigger execution does not require EXECUTE privileges, so
   revoking client EXECUTE changes nothing for the triggers themselves.

2. Changes
   - Revoke EXECUTE on `trg_snapshot_governance_policy` and
     `trg_validate_governance_policy` from PUBLIC, anon and authenticated.
     These functions run only as row-level triggers; they take no client
     calls and expose no data.
   - Pin `search_path` to the empty schema on `trg_protect_policy_versions`
     (an INVOKER trigger helper whose search_path was role-mutable), matching
     the pattern already applied to every other governance helper.

3. Security
   - Closes three Supabase security-advisor findings. No RLS, grant, table or
     data change; purely privilege hygiene on trigger-only helpers.
*/

REVOKE EXECUTE ON FUNCTION public.trg_snapshot_governance_policy()
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.trg_validate_governance_policy()
FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.trg_protect_policy_versions SET search_path = '';