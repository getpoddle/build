# Phase 5 Report — Decision Assurance and Decision Exposure Intelligence

Status: **implemented and verified** (typecheck clean, build passing, 349 tests passing / 6 skipped / 10 todo, 13 of them new). Visual verification in a browser: **pending** — this environment has no browser or screenshot tool; all page markup was verified by re-reading the written code, not by rendering.

## 1. What was built

Two new Governance surfaces, deterministic end to end:

- **Decision Assurance** (`src/pages/DecisionAssurancePage.tsx`, hash `#decision-assurance`): dashboard of deterministic governance findings for decisions in organizations the user owns or administers. Counters (decisions monitored, open findings, authorization blockers, overdue obligations, confirmed exceptions), findings-by-category chips, search plus owner and category filters, and per-finding cards with a direct Decision Record link. Clear empty states distinguish "no findings at all" from "no findings match the filters". No arbitrary severity ratings — status taxonomy only.
- **Decision Exposure** (`src/pages/DecisionExposurePage.tsx`, hash `#decision-exposure`): financial and outcome exposure analytics. Currency-grouped commitment table (pending vs authorized vs rejected, with counts), largest pending commitments table, below-target and not-measured counters, and a full outcome exposure table. Every section carries explanatory labels stating what is included, what is excluded, and what "unavailable" means.

Both reuse one shared calculation path via `src/hooks/useAssurance.ts`, so Overview and Intelligence Overview summaries and the Assurance page always show identical numbers from one shared query cache.

## 2. Data sources reused (no new backend, no migrations)

| Source | Used for |
| --- | --- |
| `decision_policy_evaluations` | Authoritative latest policy evaluation per decision (persisted by the evaluator RPC; clients cannot fabricate rows) |
| `decision_lifecycles` | Status, current approval cycle, current version, authorization state |
| `decision_multi_approvals` | Pending approver count in the current cycle only |
| `decision_outcome_plans` | Overdue review detection (`review_date`), missing-plan detection |
| `decision_financial_commitments` | Exposure amounts per currency, pending/authorized split |
| `decision_versions.content` | Versioned outcome metric commitments (current authorized version only) |
| `decision_outcome_measurements` | Latest measurement per metric for assessment |
| `domain_owners` + `profiles` | Accountable owner attribution |
| `organization_members` / `organizations` | Owner/admin gating and organization naming |
| `evaluate_decision_governance_policies` | Not re-run; consumed via its persisted output. The Decision Policy Engine was **not** duplicated |

No new tables, no RPCs, no migrations, no edge functions. Phase 3 authority tables remain undeployed and untouched.

## 3. Finding rules (deterministic)

Stable finding id = `<decision_id>:<rule>` (e.g. `…:requirement:SUPPORTING_EVIDENCE`), unique per decision and rule, stable across reloads. Findings derive from current authorized data only; there is no findings database and no dismiss action.

- **Blockers** — one finding per engine blocker (`FINANCIAL_INFO_MISSING`, `CURRENCY_MISMATCH`, `RISK_DATA_MISSING`, `RISK_DATA_UNRELIABLE`, `BOUND_POLICY_NOT_APPLICABLE`), status `authorization_blocker` for draft/in-review decisions, `confirmed_exception` otherwise.
- **Unsatisfied requirements** — one finding per unsatisfied engine requirement (`ACCOUNTABLE_OWNER`, `SUPPORTING_EVIDENCE`, `OUTCOME_COMMITMENTS`, `RISK_ASSESSMENT`), status `outstanding_prerequisite` for draft/in-review (never a violation), `confirmed_exception` once authorized.
- **Pending authorizations** — in-review decisions with pending approvers in the current cycle; status `pending_authorization`. Never applied to drafts.
- **Overdue outcome reviews** — authorized decisions with a passed `review_date`; status `overdue_obligation`.
- **Missing outcome plans** — authorized decision with no outcome plan; status `confirmed_exception`.
- **Evaluation unavailable** — organization decision with no persisted evaluation; status `evaluation_unavailable` (a gap, never a violation), also tracked separately.
- **Institutional authority** — the deployed evaluator never returns `require_institutional_authority`, and the Phase 3 backend is undeployed, so no institutional-authority finding is produced. The category exists and stays flag-gated with `FLAGS.authorityGrants = false`.

Policies not applying (`PERSONAL_WORKSPACE`, `NO_APPLICABLE_POLICIES`, `NO_BOUND_POLICIES`), satisfied requirements and blocker-free evaluations produce **no** findings. `evaluation_mode` (`current` vs `bound`) is surfaced on each finding card; no retroactive policy application occurs because findings only restate the engine's own persisted results.

## 4. Financial methodology

- Grouped strictly **per currency**; never converted or mixed. Currencies are uppercased/trimmed; rows with a non-numeric or missing amount are excluded and shown as unavailable, never estimated.
- Classification follows the decision's lifecycle status: `draft`/`under_review` → pending; `approved`/`owner_signed_off` → authorized; `rejected` → blocked (reported separately, excluded from both totals).
- One commitment row counts in exactly one bucket — no double-counting across versions (commitments are decision-level rows, not version copies).
- No org-wide financial risk score is computed anywhere.

## 5. Outcome methodology

`src/lib/assuranceLogic.ts` mirrors the Decision Record's `assess` logic exactly: `higher_is_better`/`lower_is_better` directional deltas, `target_range` membership, `milestone` boolean, `qualitative` → human review (never numerically graded). Only the current authorized version's metrics are assessed against their latest measurement. Underperformance ("below") and missing measurement ("unmeasured"/"review") are always distinguished. No single aggregate score exists — per-metric rows only.

## 6. Access control

- Both pages load only decisions in organizations where the user holds an `owner` or `admin` role; personal and member-only decisions are excluded before any query.
- Every query runs through the existing Supabase client with RLS enforced server-side; no new policies or grants were needed.
- Decision-level visibility is preserved: data is read only through existing RLS-scoped tables, so decisions a user cannot see cannot influence findings.
- Batched queries only (`Promise.all` of six `.in('workspace_id', …)` selects for assurance; three for exposure) — no per-decision request storms. Owner names are batched in one extra select.
- No unauthorized exposure of titles, evidence or commitments: only owner/admin org members reach these pages at all.

## 7. Files

- `src/lib/assurance.ts` — dataset loaders and finding rules (RLS-scoped batch queries).
- `src/lib/assuranceLogic.ts` — pure deterministic helpers (currency grouping, metric assessment), Node-testable.
- `src/hooks/useAssurance.ts` — shared react-query hook (single cache entry for all consumers).
- `src/pages/DecisionAssurancePage.tsx`, `src/pages/DecisionExposurePage.tsx`.
- `src/tests/assuranceCalculation.test.ts` — 13 new deterministic tests.
- Wiring: `src/lib/navStructure.ts` (nav targets), `src/lib/featureFlags.ts` (flags flipped), `src/App.tsx` (lazy imports, persistent pages, hash routing, render branches), `src/hooks/useWorkspaceAccess.ts` (additive `organization_id` field on the workspace summary), `src/pages/Overview.tsx` and `src/pages/IntelligencePage.tsx` (verified summary cards linking to Decision Assurance).

## 8. Flags

`decisionAssurance: true`, `decisionExposure: true` — flipped only after implementation and verification, per the brief. `authorityGrants` remains `false`.

## 9. Test results (executed)

- `npm run typecheck` — clean.
- `npm test` — 349 passed, 6 skipped, 10 todo (was 336 passed; +13 new deterministic tests covering per-currency grouping, pending/authorized/rejected separation, owner-sign-off-as-authorized, non-numeric exclusion, all five measurement types, unmeasured vs below distinction, and malformed-payload handling).
- `npm run build` — passing (16.4s).
- Not executed: browser-based visual verification (no browser available) — reported as pending per the brief.

## 10. Dependencies and blockers

None new. All data sources were already deployed and RLS-protected. No undeployed migrations were needed, so none were prepared.

## 11. Phase 6 readiness

Ready. Phase 5 ships purely additive oversight surfaces with no schema, RPC or lifecycle changes. Anything Phase 6 needs (the finding taxonomy, the shared assurance hook, the exposure dataset shapes) is importable as-is. Per the brief, no Phase 6 work was started.
