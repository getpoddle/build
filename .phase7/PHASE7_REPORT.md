# Phase 7 Report — Delegation of Authority and Connected Product Experience

## 1. Scope

Two-part brief: (A) complete the Delegation of Authority feature — evaluator correctness, historical integrity,
security review, management page, connection to governance surfaces; (B) connected product experience — unified
contextual guidance, Decision Journey, contextual links, "How Poddle Works", improved empty states.

Constraint honored throughout: **no migration was applied to the shared production database**, and the
`authorityGrants` feature flag remains **disabled**.

## 2. Part A — Delegation of Authority

### 2.1 Evaluator correction (`verify_authority_grant`, `.phase3/migration/20261129101000_authority_evaluator.sql` region, edited in schema file)

The original evaluator selected one candidate grant with `ORDER BY ... LIMIT 1` **before** scope/category/
currency/limit checks. A high-ceiling grant failing the category check masked a valid lower grant. Rewritten as
a candidate loop: every eligible grant is fully evaluated in a deterministic order (unlimited ceiling first, then
highest limit, soonest expiry, id tiebreak); the first grant that satisfies **all on its own** — scope, category
(empty array = all categories), exact currency match (never converted), amount present, amount at or below
ceiling — wins. Reason codes and messages are captured from the first evaluated candidate only. Grants are never
combined. Success returns the grant's identity, title, scope, categories, limit, currency and validity window.

### 2.2 Historical integrity (schema + RPC integration)

`decision_authority_verifications` now records an immutable snapshot at authorization time: `authority_title`,
`authority_scope`, `authority_categories`, `authority_financial_limit`, `authority_financial_currency`,
`authority_valid_from`, `authority_valid_until`, `decision_version_id`. All four SECURITY DEFINER RPC insert
points (multi-approver submit, multi-approver approve, lifecycle submit, lifecycle approve + final re-verify)
populate the snapshot from the evaluator's return payload. Later grant amendments can never change the meaning of
a past authorization.

### 2.3 Security review

- **Grant creation**: INSERT policy restricted to org owners (`get_organization_role`) **and** now requires the
  grantee to be a member of the same organization (verified `workspace_members` / `workspaces.organization_id`
  exist in the deployed baseline).
- **Revocation**: only via `revoke_authority_grant` (SECURITY DEFINER, `FOR UPDATE` row lock, mandatory reason,
  history preserved — UPDATE never DELETE). Races between revocation and approval resolve inside the RPC under
  the row lock.
- **Self-approval prevention**: unchanged, preserved.
- **Client writes**: none. Verifications are written only by RPCs; clients are SELECT-only.
- **Cross-org protection**: membership predicate added at grant creation; RLS unchanged.

### 2.4 Management page (`AuthorityGrantsSection.tsx`)

Complete: introduction with FeatureGuide (full variant) and the mandatory-authority explanation; register of all
grants with states (Active / Expiring within 30 days / Expired / Revoked / Not yet valid); **search by title or
member**; **status filter**; grants grouped by state when more than five exist; create flow with helper text
("Leave unchecked to authorize without a financial limit. Amounts are never converted between currencies.";
"After expiry the grant can no longer authorize new decisions; past authorizations are preserved."); revoke with
mandatory reason; per-grant verification history; improved empty state with conditional first-grant button.
Stats derive from actual records.

### 2.5 Connection to governance surfaces

- **Decision Governance tab**: already surfaces the institutional-authority requirement with amount/currency; now
  the decision's verification history is available through the trail (below).
- **Decision Approval panel**: authority explanation present at submission and at approval (multi and single).
- **Decision Trail**: approval events and authority verifications are recorded by the same RPCs; the trail's
  approval labels already render these events when the flag is enabled.
- **Decision Assurance** (`assurance.ts`): prerequisites (drafts, awaiting approvers) are never violations;
  institutional-authority findings are explicitly not produced while the backend is undeployed — a historically
  valid authorization can never be flagged as a violation due to a later expiry.

## 3. Part B — Connected Product Experience

- **Guidance config** (`src/lib/featureGuides.ts`): 21 guides (added `decision-record`), each with
  what/why/how/when/requires/next, connects, and distinctions. All cross-references verified by test to point at
  existing guides. The Delegation guide's `what` is the exact required sentence: *"Delegation of Authority
  defines who is empowered to authorize particular decisions within your organization, including the applicable
  financial limits, decision categories and validity periods."* Fixed a stray non-ASCII character and converted
  label-style `distinguishes` references to guide ids.
- **FeatureGuide component** (`src/components/FeatureGuide.tsx`): short variant (one-line what) and full variant
  (expandable "How this works": why, how steps, when, requires, next, distinctions, connects with links).
  Keyboard-operable, collapsed by default, no modals, no extra AI calls.
- **Short descriptions beneath headings** on: Overview, Decision Ledger, Decision Map, Decision Trail,
  Governance Dashboard, Decision Assurance, Decision Exposure, Intelligence, My Approvals, Reports,
  Organization (Decision Overview), and the Decision Record journey header.
- **Decision Journey panel** (Decision Record, above the tab bar): five stages derived from actual data —
  context recorded, evidence (only when a policy requires institutional authority; otherwise not applicable),
  policy prerequisites (completed/outstanding/blocked/not applicable), independent approval (from real lifecycle
  state and cycle number), outcome commitments (real metric count and latest measurement). Live next-action line
  by lifecycle status and a link to the Approvals tab. Does not duplicate the policy evaluator — it renders the
  persisted evaluation.
- **Contextual links**: reports page routes each report to where it is generated; overview cards link to the
  action's real surface; assurance/exposure findings open the decision record; journey links open Approvals.
- **"How Poddle Works"** (`src/pages/HowPoddleWorksPage.tsx`): new route `#how-poddle-works`, discreet sidebar
  entry at the end of the sidebar list (no new nav category), with a five-step scenario walkthrough and a
  searchable, expandable list of every capability, each rendering the full FeatureGuide. Guide ids that are not
  nav ids are mapped to hosting surfaces (`decision-record` → ledger, `ownership` → administration, `evidence` →
  ledger, `decision-replay` → trail, `decision-policies`/`decision-governance` → governance) so no link is dead.
- **Empty states**: policies (with first-policy action when permitted), My Approvals (what will appear and that
  reviews never time out automatically), Overview pending approvals, Outcome commitments on Exposure and
  Intelligence — all using the brief's required copy or a faithful superset.
- **Preserved**: design system, purple/navy identity, dark mode, all routes, Teams entry points, PDF exports,
  guest homepage, progressive disclosure.

## 4. Validation (executed vs. static)

Executed in this environment:
- `tsc --noEmit -p tsconfig.app.json` — clean after every change batch.
- Full test suite: **18 files, 375 passed, 6 skipped, 10 todo** (361 passing before; 14 new tests).
- New regression tests:
  - `src/tests/guidanceIntegrity.test.ts` (6): config completeness, connect/distinguish targets exist, exact DoA
    explanation present, no stray non-ASCII, and **no dead links** — every connect target is a real nav id, a
    flag-gated nav id, or a remapped guide id.
  - `src/tests/authorityGrantLogic.test.ts` (8): usability window, revocation dominance, expiry, not-yet-valid,
    explicit unlimited authority, human-readable category labels.
- Production build: `npm run build` succeeded (17.7 s).

Static inspection only (cannot be executed here): runtime behavior of the corrected evaluator against real data,
revocation-vs-approval race under load, and rendering on poddleme.com — no browser or staging runtime exists in
this sandbox.

## 5. Deployment blocker (a7) — stated exactly

**No staging database is available, and the production database is shared with live traffic (76 users, 12
organizations). The three prepared migrations (`.phase3/migration/20261129100000` schema, `…101000` evaluator,
`…101100` RPC integration) are idempotent, additive and reviewed, but were NOT applied. Until they are deployed
to production, the `authorityGrants` feature flag stays `false` and no authority UI or verification is reachable.
Deployment requires applying the three migrations in order to the production database during a low-traffic
window, then running the validation matrix (grant creation by owner only, grantee membership rejection, revocation
racing approval, verification snapshots, evaluator selection matrix) before enabling the flag.** No part of this
brief was auto-published; nothing was enabled in production.

## 6. Known limitations

- `grant_version_id` snapshot column exists in the schema but is not populated by the RPC inserts (reserved for
  future grant versioning; harmless, documented here).
- Runtime validation of the SQL evaluator could only be static: the migration files are reviewed and the SQL is
  syntactically checked, but executing them required the staging database that does not exist.
