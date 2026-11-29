# Phase 3 Report — Poddle Delegation of Authority

Status: IMPLEMENTATION COMPLETE as source; **migration deployment blocked** (see Part 9).
Phase 4 NOT started (per instructions).

---

## Part 1 — Implementation summary

Phase 3 adds configurable institutional authorization rights: organizations can grant named
members the authority to approve particular decisions, within decision categories, financial
ceilings and validity periods, without hardcoded corporate roles. Authority verification is
integrated into the existing Phase 2 policy engine and every approval pathway, additively:
when no policy requires institutional authority, behavior is byte-for-byte identical to
Phase 2.

The connected database was confirmed in Phase 2 as the shared production instance
(76 users, 12 organizations). Per brief §7, no unvalidated authorization migration was applied
to it. The complete migration set was therefore prepared as reviewed source under
`.phase3/migration/` and validated by static analysis only. The application layer was
implemented to consume the new schema and is inert (no errors, no behavior change) until the
migrations are deployed.

## Part 2 — Files modified

New:
- `.phase3/migration/20261129100000_delegation_of_authority.sql` — grants table, policy column,
  verification table, RLS, `verify_authority_grant` helper (not applied).
- `.phase3/migration/20261129101000_authority_evaluator.sql` — evaluator replacement adding
  `require_institutional_authority`, `financial_total`, `financial_currency` and the
  `INSTITUTIONAL_AUTHORITY` requirement (not applied).
- `.phase3/migration/20261129101100_authority_rpc_integration.sql` — the four approval RPC
  replacements with authority verification on all pathways (not applied).
- `src/lib/authorityGrant.ts` — shared types, display-state helpers, category options, loader.
- `src/components/AuthorityGrantsSection.tsx` — Delegation of Authority admin section.

Modified:
- `src/pages/Organization.tsx` — renders `AuthorityGrantsSection` alongside Decision Policies
  (owner-only administration, same directory as policies).
- `src/components/DecisionGovernanceTab.tsx` — institutional-authority requirement display.
- `src/components/DecisionApprovalPanel.tsx` — authority guidance for draft submission,
  multi-approver selection and the pending-approval state.
- `src/lib/governancePolicy.ts` — optional new evaluation fields (`evaluation_mode` etc.
  already from Phase 2; now `require_institutional_authority`, `financial_total`,
  `financial_currency`).

## Part 3 — Database migrations

Prepared (deployment blocked, Part 9):

1. **`20261129100000_delegation_of_authority.sql`**
   - `organization_authority_grants`: organization_id, grantee_user_id, authority_title (free
     text, 1–120 chars — no hardcoded roles), scope (`financial`/`non_financial`/`all`),
     applicable_categories (empty = all), financial_limit + financial_currency (limit implies
     currency), valid_from, valid_until (optional), status (`active`/`revoked`), granted_by,
     revoked_by, revocation_reason, server timestamps. CHECK constraints enforce limit→currency,
     validity window ordering, and that revocation carries actor + reason. No DELETE is
     possible: revocation is an UPDATE preserving history.
   - `decision_governance_policies.require_institutional_authority boolean DEFAULT false` —
     participates in the existing version-snapshot trigger, so bound cycles keep their value.
   - `decision_authority_verifications`: immutable server-written rows (workspace, cycle,
     approver, grant, policy version, decision amount + currency, outcome, verified_by).
   - RLS deny-by-default: org members SELECT; org owners INSERT/UPDATE (column-restricted);
     nobody DELETEs grants; verification rows are SELECT-only for clients.
   - `verify_authority_grant(org, user, category, amount, currency, require_financial)` helper
     returning `{valid, reason_code, message, grant_id, ...}`.

2. **`20261129101000_authority_evaluator.sql`** — evaluator replacement (full body above).
3. **`20261129101100_authority_rpc_integration.sql`** — RPC replacements (full body above).

## Part 4 — Authority verification architecture

`verify_authority_grant` selects the single best covering grant for (organization, member,
category, amount, currency, financial scope):

- status `active`, `valid_from <= now()`, `valid_until IS NULL OR > now()` — expired and
  revoked grants are never returned;
- scope must match the decision's financial character;
- category coverage (empty array = all categories);
- when the grant has a financial limit, the decision currency must equal the grant currency
  (no conversion is ever performed) and the amount must be ≤ the limit;
- **grants never combine** — the single highest valid grant must cover the whole amount, so
  two 5,000 grants can never authorize a 8,000 decision;
- an unrestricted (no-limit) grant ranks above limited ones only if it also covers the
  category/scope; ranking is deterministic.

Return values carry machine-readable reason codes used verbatim in blockers and UI:
`AUTHORITY_MISSING`, `AUTHORITY_SCOPE_MISMATCH`, `AUTHORITY_CATEGORY_MISMATCH`,
`AUTHORITY_CURRENCY_MISMATCH`, `AUTHORITY_AMOUNT_MISSING`, `AUTHORITY_LIMIT_EXCEEDED`.

## Part 5 — Policy Engine integration

- Policies gain `require_institutional_authority`. When false (the default), **zero behavior
  change** — no authority checks are added to any pathway (backward compatibility verified in
  the migration design; runtime validation blocked per Part 9).
- The evaluator flags the requirement and exposes `financial_total`/`financial_currency`
  (single-currency discipline: mixed-currency decisions yield a null currency and the RPCs
  refuse to guess — `AUTHORITY` verification cannot proceed without conversion, which is
  forbidden).
- Submission (single and multi) verifies every approver's grant and writes verification rows.
- Approval re-verifies the acting approver against the **bound** policy snapshot.
- **Final authorization re-verifies every recorded approval**; an authority that expired or was
  revoked after approving blocks completion with a named reason.
- Owner sign-off is blocked when the policy requires institutional authority — a grant cannot
  make the submitter independent of themselves.
- Authority grants confer no workspace access and bypass no eligibility rule: approvers must
  still be workspace owners/admins, distinct, non-self, mandatory authorities, quorum, hash
  binding — all Phase 2 checks run unchanged and before/alongside authority checks.

## Part 6 — Security protections

| Requirement | Mechanism |
|---|---|
| Cross-organization access | RLS on both new tables resolves the org through `get_organization_role`; evaluator/RPC re-check membership server-side. |
| Unauthorized grant creation | INSERT policy requires org owner and `granted_by = auth.uid()`. |
| Unauthorized modification | UPDATE policy requires org owner; column-restricted grant prevents changing identity fields (id, organization, grantee, granted_by, created_at) AND prevents changing revocation fields (status, revoked_by, revocation_reason) — those move only through the `revoke_authority_grant` RPC. |
| Unauthorized/duplicate revocation | `revoke_authority_grant(p_grant_id, p_reason)` is the only revocation path: SECURITY DEFINER, caller must resolve to org owner via `get_organization_role`, actor is always `auth.uid()` (never client-supplied), non-revocable by non-owners, raises on already-revoked grants (no duplicate revocation), row locked `FOR UPDATE` so it is atomic against concurrent authority checks — any verification in flight either completes against the active grant or sees the revoked one. Reason is mandatory and stored with actor and server timestamp; history is preserved (UPDATE, never DELETE). |
| Self-approval through grants | Submitter cannot appear in the approver array (existing check); authority-requiring policies block owner sign-off; approve-time re-check rejects the submitter. |
| Authority escalation via client | Verification rows are written only by SECURITY DEFINER RPCs; clients hold SELECT only on `decision_authority_verifications` and no INSERT/UPDATE exists. |
| Fabricated verification | Same as above; the recorded `verified_by` is the server actor inside the definer function. |
| Approval beyond limits | Ceiling check at submit, at each approval, and at final authorization; combining grants impossible by construction. |
| Expired/revoked use | Validity window checked on every verification, including re-verification of all prior approvals at final authorization. |
| Prior protections | All Phase 2 RLS, triggers, grants and function search-path settings preserved; EXECUTE revoked from PUBLIC/anon on all new/replaced functions. |

## Part 7 — UI implementation

- **Delegation of Authority section** (Organization page, alongside Decision Policies, org
  owners administer): grants list with title, grantee, granter, scope, categories, ceiling +
  currency, validity window, and Active / Expired / Not-yet-valid / Revoked indicators derived
  from real dates; grant creation form (member picker, configurable title, scope, categories,
  optional ceiling + currency, valid-from, optional expiry); revocation requiring a reason with
  an explicit "revoking does not delete history" notice; per-grant authority history view.
- **Governance tab** (Decision Record): shows "Institutional authority required" with the
  decision's financial total and currency when the bound/active policy requires it.
- **Approval panel**: draft state explains the authority requirement and that authority is
  verified at submit and again at approval; multi-approver selection repeats the requirement
  with the ceiling; pending approvers see that their authority will be verified when they
  approve.
- All indicators render from actual server evaluation fields; no fabricated scores or ratings.
- Existing design system used throughout (same panel styles, tokens, icons as Phase 2).

## Part 8 — Actual test results

Executed:
- `npx tsc --noEmit` — pass (exit 0).
- `npm run build` — pass (latest run after the revocation correction, built in 9.8 s).
- Static review pass over all three migration files (constraint coverage, grant symmetry,
  reason-code consistency, preserved Phase 2 logic in the four replaced RPCs — diffed
  section-by-section against the Phase 2 live bodies in `.phase2/live/`).

Not executed — the entire §8 runtime validation matrix is blocked by the §7 environment
constraint (see Part 9): valid authority within limit, exactly at limit, exceeding limit,
currency mismatch, category mismatch, expired authority, revoked authority, unauthorized grant
creation, cross-org access, self-approval attempts, revocation mid-cycle, multiple designated
authorities, historical preservation, no-authority backward compatibility, existing single and
multi-approver workflows, owner sign-off restrictions. These require the migrations to exist in
a testable database and cannot be truthfully reported as passing.

## Part 9 — Outstanding blockers

**Migration deployment blocker (brief §7).** The connected database is the shared production
instance and no isolated staging database is available in this environment. Per §7 — "Do not
apply further unvalidated authorization migrations directly to it" — the three Phase 3
migrations were prepared as reviewed source and NOT applied. Runtime validation (Part 8) is
therefore pending. To unblock: provision a staging Supabase project (or a local `supabase
start` stack), apply the three migrations from `.phase3/migration/` in order, run the §8
matrix there, then apply to production. The migrations are idempotent and safe to replay.

## Part 9a — Post-report correction (revocation, resolved)

The revocation path flagged in the original report has been corrected in this update:

- Added `revoke_authority_grant(p_grant_id uuid, p_reason text)` to the first migration
  (`20261129100000_delegation_of_authority.sql`, section 7): SECURITY DEFINER, actor derived
  exclusively from `auth.uid()`, caller must be an owner of the grant's organization, reason
  mandatory, duplicate revocation rejected, executed under a row lock (`FOR UPDATE`) so it is
  atomic with pending authority verifications; history preserved (UPDATE, never DELETE).
- Tightened the column-restricted UPDATE grant so clients can no longer write `status`,
  `revoked_by` or `revocation_reason` directly — revocation is only possible through the RPC.
- `AuthorityGrantsSection` now calls `revoke_authority_grant` instead of a direct table update.
- Reviewed the remaining authority administration operations for similar client-side write
  issues: grant creation already records `granted_by` server-side (column default
  `auth.uid()` plus an INSERT policy that rejects any forged value) and updates of
  administrative fields (title, scope, categories, limits, validity window) are owner-only via
  the column-restricted grant, so no other client-fabricated identity path exists.

The remaining deployment blocker is unchanged: no isolated database is available, so the
migrations — including this correction — remain prepared-but-unapplied, and the §8 runtime
validation matrix (including the revocation scenarios: unauthorized revocation attempt,
cross-organization revocation attempt, duplicate revocation, revocation mid-approval-cycle,
and evidence preservation after revocation) has not been executed.

## Part 10 — Readiness for Phase 4

- Application layer is complete and builds clean, including the server-side revocation
  correction; it is inert until the migrations deploy (the new UI sections will surface load
  errors gracefully rather than break pages).
- Once the migrations are applied and the §8 matrix passes — including the revocation
  scenarios listed in Part 9a — Phase 4 (application redesign) can proceed on a stable
  authority model.
- Phase 4 NOT started, per "Do not proceed to Phase 4 without further instructions."
