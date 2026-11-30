# Authorization Architecture Assessment — Separating Institutional Authority from Platform Administration

Status: **Assessment only.** No production authorization logic was modified, no migration
applied, nothing published, Delegation of Authority not enabled. This document is the
review artifact requested before any change is approved.

---

## 1. Authorization architecture audit

Every dependency on workspace owner/admin status for decision authorization, verified
against live migrations and the `.phase2` function definitions:

| Surface | Location | Current rule |
|---|---|---|
| Workspace roles | `workspace_members.role` (`owner`/`admin`/`member`) | Only `owner`/`admin` count as approvers |
| Decision ownership | `decision_lifecycle_action` submit/reopen/withdraw/amend gate | `v_role IN ('owner','admin')` OR `workspaces.decision_owner_override_user_id` OR `domain_owners` owner/backup for the workspace's `decision_category` |
| Single-approver RPC | `decision_lifecycle_action` (submit) | Approver must be owner/admin — "The approver must be an owner or admin of this workspace" (22023) |
| Single-approver RPC | `decision_lifecycle_action` (approve/reject/request_changes) | Caller must be the assigned approver **and** still owner/admin — "Approver no longer has owner or admin access" |
| Multi-approver RPC | `decision_multi_submit` | Every selected approver must be owner/admin — "All approvers must be workspace owners/admins" (42501); also 2–30 distinct, submitter excluded |
| Multi-approver RPC | `decision_multi_action` | Approving approver must still be owner/admin mid-cycle (fail closed on demotion) |
| Policy-required authorities | `policy_hooks_multi` / `policy_hooks_lifecycle_signoff` | `designated_authorities` must be *included among* approvers; the owner/admin check runs **on top of** it, so a designated authority who is a mere member is rejected by the role check |
| Independent approval | single + multi workflows | Submitter cannot approve (self blocked in both); multi requires ≥2 distinct approvers; owner sign-off is a separate, explicitly non-independent pathway |
| Approval record guards | `decision_multi_approvals` guard trigger | Direct INSERT/UPDATE/DELETE blocked; changes only through audited RPCs |
| RLS | `is_workspace_member` gates SELECT on workspaces, `decision_lifecycles`, `decision_multi_approvals`, `domain_owners`, member list | **Membership-based, not role-based** — any member (hence any would-be approver) can already read what they must review |
| Approval inbox | `MyApprovalsPage` queries | Reads `decision_lifecycles` / `decision_multi_approvals` filtered by assigned approver; visibility comes from RLS, the UI only hides |
| Pending DoA migrations | `.phase3/migration/20261129100000`, `20261129101000`, `20261129101100` | `verify_authority_grant` exists only here (5 call sites in `20261129101100`); zero in live code; `FLAGS.authorityGrants` is `false` |
| Version/evidence integrity | `decision_versions` content-hash binding, `decision_material_hash` re-check at decision time, snapshot/evidence integrity migrations | Approvals are bound to an immutable content hash; material changes force resubmission |

**Conclusion of the audit:** approver eligibility is hard-coupled to owner/admin in both
layers. An ordinary member cannot be assigned as approver today by any path, including
policy designation. Meanwhile, read access — the thing an approver actually needs — is
already membership-based, so membership alone poses no access barrier to approval. The
conflation is purely in the eligibility predicates, not in the access model.

## 2. Proposed separated permission model

Five distinct layers, each independently checkable server-side:

1. **Platform administration** — org role (`owner`/`admin` via `get_organization_role`),
   workspace admin. Governs settings, members, billing. *Never* grants decision authority
   by itself after this change.
2. **Workspace membership** — `is_workspace_member`. Governs read access only.
3. **Decision-specific responsibility** — the existing decision-owner notion (workspace
   owner, `decision_owner_override_user_id`, `domain_owners` owner/backup for the
   category). Governs who may submit/amend/withdraw/reopen. **Unchanged** by this
   proposal; it is already separated from admin and correctly broader than it.
4. **Explicit approval assignment** — new. A row in a proposed
   `decision_approver_assignments` table (workspace_id, user_id, granted_by,
   granted_at, revoked_at, scope) written only by authorized parties (decision owners,
   workspace admins — via a SECURITY DEFINER RPC, never direct table writes).
5. **Institutional delegated authority** — the pending DoA layer
   (`organization_authority_grants` + `verify_authority_grant`). Where a policy requires
   institutional authority, the approver must additionally hold a valid, unexpired,
   in-scope grant, verified by the same RPC the pending migration already calls.

**Eligibility predicate, proposed** (replacing `role IN ('owner','admin')` in the approver
checks of `decision_lifecycle_action`, `decision_multi_submit`, `decision_multi_action`):

```
is_eligible_approver(workspace_id, user_id) :=
    is_workspace_member(workspace_id, user_id)
AND has_explicit_approver_assignment(workspace_id, user_id)   -- new table, or legacy: role IN ('owner','admin')
AND (NOT policy_requires_institutional_authority
     OR verify_authority_grant(workspace_id, user_id, ...))
AND user_id <> submitted_by                                   -- independence, unchanged
```

Key properties:

- Ordinary membership alone never grants approval authority — an explicit assignment
  from an authorized party is always required (brief §2 satisfied).
- Existing owner/admins keep working via a **legacy equivalence** (see §5), so nothing
  breaks on rollout.
- Admins do **not** bypass institutional authority: when a policy requires a grant, the
  grant check applies to everyone, including admins (brief §3 satisfied).
- The assignment check runs at **submit time and again at decision time**, preserving
  today's fail-closed demotion behavior (replaced by assignment-revocation checks).

## 3. Security requirements preserved

All maintained verbatim by the proposed predicate: organization/workspace isolation
(everything stays scoped by `workspace_id` and membership), independence (self-approval
still blocked in both workflows), policy-required approvers and minimum counts, version
bound approvals (content-hash binding untouched), evidence integrity, historical
authorization records (append-only events untouched), revocation and membership checks
(broadened from role-demotion to assignment-revocation), concurrency protections
(`FOR UPDATE` row locks unchanged), audited lifecycle transitions. The owner/admin
checks are **replaced, not deleted** — legacy equivalence keeps them meaningfully
enforced during rollout.

## 4. Alignment with the pending Delegation of Authority

The three prepared migrations (`20261129100000_delegation_of_authority`,
`20261129101000_authority_evaluator`, `20261129101100_authority_rpc_integration`)
already introduce `verify_authority_grant` and wire it into the lifecycle and multi
RPCs. Under the proposed model they apply unchanged, and the `role IN ('owner','admin')`
predicates they currently *retain* would be relaxed in a follow-up migration to the
assignment-based predicate above. That ordering matters: DoA lands first with
admin-only approvers (strictly additive), then the eligibility migration widens the
pool. `FLAGS.authorityGrants` stays `false` and nothing is applied until the review of
this document approves it. The proposed architecture explicitly supports ordinary
members holding valid grants without admin privileges once the flag is enabled.

## 5. Backward compatibility and migration/rollout strategy

Four stages, each independently reversible:

1. **Additive migration** — create `decision_approver_assignments` (RLS on, 4 policies
   scoped to `authenticated`, member-read/owner-admin-write via RPC only; grant
   SELECT to `authenticated`, EXECUTE on the management RPC to authenticated). No
   existing table, function, or policy touched. Existing decisions, approval requests,
   policies, roles, and history untouched.
2. **Legacy equivalence** — the eligibility helper treats every current owner/admin as
   implicitly assigned (backfill rows or `OR role IN ('owner','admin')` inside the
   server-side predicate). No existing member's privileges change; no historical
   approval is invalidated; nothing silently expands.
3. **RPC cutover** — replace the three role predicates with the assignment-based
   predicate (single migration, transactional). In-revision: approvals mid-cycle keep
   working because assigned approvers remain assigned; a mid-cycle *demotion* today
   fails closed, and under the new model a mid-cycle *revocation* fails closed the
   same way.
4. **DoA flag** — only after stages 1–3 are validated: apply the three pending DoA
   migrations, then flip `FLAGS.authorityGrants`.

Rollback at any stage: stage 3's migration is a function rewrite; re-applying the
previous function bodies restores the current behavior instantly without data loss.

## 6. Frontend alignment already applied in this phase (UI-only, no backend change)

- New shared helper `src/lib/approverEligibility.ts` — the single frontend mirror of the
  server-side rules (submit gate: role OR decision-owner OR override; approver gate:
  role; policy designation as marker; authority grants behind the disabled flag).
  The interface now reflects server eligibility rather than independently deciding it.
- `DecisionApprovalPanel` categorizes the approver directory: eligible approvers with a
  "Policy-required" marker on designated authorities, and a collapsible list of members
  who cannot be selected, each with the exact human-readable reason.
- `DecisionRecordPage` header **Submit for Approval** button now uses the same shared
  eligibility rule — this fixes a confirmed defect: the button previously required
  owner/admin role, wrongly excluding registered domain owners/backup owners and
  designated owner overrides whom the backend *does* permit to submit.

## 7. Testing strategy (for the future implementation phase)

Frontend unit tests (vitest, mirroring the helper): assigned-member eligible,
unassigned member rejected, self blocked, policy designation as marker, grant-gating
only when the flag is on. Nine such tests already exist for the helper.

Server-side test matrix, to run as `DO $test$` blocks in the style of
`supabase/tests/decision_approval_integrity.sql` (each block raising TEST_RESULTS to
roll back), once implementation is approved:

1. Ordinary member explicitly assigned → eligible in single and multi workflows.
2. Unassigned member attempting approval → rejected with the assignment error.
3. Assigned approver attempting administrative actions (role change, member add,
   settings write) → rejected by the existing admin checks.
4. Administrator lacking required institutional authority, policy requiring it →
   submit/approve rejected (admin does not bypass).
5. Policy-required approver without administrative privileges → accepted (the core
   enterprise case).
6. Cross-organization approval attempt → rejected by membership scoping.
7. Revoked authority mid-cycle → subsequent approve fails closed.
8. Removed workspace membership mid-cycle → read and approve fail closed.
9. Expired authority → rejected.
10. Independent approvals: submitter self-approval blocked (single + multi); ≥2
    distinct approvers enforced; owner sign-off not counted as independent.
11. Concurrent approval and revocation: row-lock serialization (two-session check
    required, as the existing integrity test notes).
12. Historical approval integrity: completed requests, events, and version bindings
    unchanged across the cutover.

## 8. Affected files (implementation phase, upon approval)

- New migration: `decision_approver_assignments` table + RLS + management RPC.
- Modified migration: `decision_lifecycle_action`, `decision_multi_submit`,
  `decision_multi_action` (predicate swap only; messages updated accordingly).
- Reused pending: the three `.phase3` DoA migrations, applied only at stage 4.
- Frontend: `src/lib/approverEligibility.ts` (predicate swap to assignment-based),
  `DecisionApprovalPanel` (assignment-aware selection), `DecisionRecordPage`
  (header button already fixed this phase).
- Tests: `src/tests/approverEligibility.test.ts`, new `supabase/tests` blocks per §7.
