/*
# Governance enforcement corrections (Phase 2 continuation)

1. Purpose
Applies the enforcement-correction brief:
- Two evaluation modes on the policy evaluator: "current" (evaluate
  the active policy definitions; used for drafts and new submissions)
  and "bound" (evaluate the immutable policy version snapshots bound
  to an approval cycle; used while a cycle is in flight). Ordinary
  policy modifications or deactivations can no longer silently change
  the requirements of an in-flight cycle.
- Designated authorities are now MANDATORY PARTICIPANTS, not an
  exclusive approver set: every authority must be selected as an
  approver, additional eligible approvers are permitted, and final
  authorization is blocked until every required authority approved.
- Single-approver bypass guard: the legacy single-approver workflow is
  rejected outright whenever a policy requires more than one approver
  or more than one designated authority, with guidance to use the
  multi-approver workflow. The same guard is re-checked at approval
  time against the bound policy versions.
- Owner Sign-off is no longer categorically blocked. It is blocked
  only when a policy requires independent approval, when policy
  prerequisites are unsatisfied, or when policy blockers exist. Where
  permitted, the governance evaluation is preserved in the sign-off
  event payload.
- All JSON-array UUID extraction now uses jsonb_array_elements_text
  (safe against quoted string elements) instead of a::text::uuid.
- New delete guard on decision_governance_policies: a policy with any
  recorded versions, evaluations or bound cycles cannot be deleted
  (deactivate instead), so historical references are always preserved.

2. Functions replaced (CREATE OR REPLACE, full bodies)
- evaluate_decision_governance_policies(uuid, integer, boolean)
  - new p_bound argument; signature change via DROP + CREATE
- decision_multi_submit(uuid, uuid[], text)
- decision_multi_action(uuid, text, text)
- decision_lifecycle_action(uuid, text, text, uuid)
- decision_owner_signoff(uuid, text)

3. New triggers
- trg_prevent_policy_delete on decision_governance_policies (BEFORE
  DELETE); allows delete only when the policy has no recorded history.

4. Security
- Evaluator: REVOKE from PUBLIC/anon, GRANT to authenticated and
  service_role. Delete-guard trigger function: REVOKE from PUBLIC/anon.
- No RLS or grants on tables change in this migration.
*/
