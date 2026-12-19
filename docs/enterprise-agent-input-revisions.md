# P0 Phase 10a — permanent invalidation of agent policy bindings

This is an isolated review candidate, **not an execution permit or a deployed migration**.

## Behavior
- Source row inserts, material updates and deletes advance transactional revision counters in the same commit as the source change. Changing and restoring the original value cannot restore a historical binding, including changes within the same committed transaction.
- The private policy snapshot contains the decision, organization, account, authorization, four required runtime product and maintenance revisions. The existing immutable digest binds them to the action and governance content using the same PostgreSQL read snapshot. No new public fields or scope identifiers are exposed.
- GET policy-mode recovery and human review summary already recheck the full digest, so a stale binding shows `matches_current_inputs: false`, zero current recommendations and historical receipt counts; the recorded denial is preserved and inactive credentials still cannot recover authorization. The app review inbox disables review actions. A fresh request ID is required for a new binding.
- A legacy binding without revisions is stale after upgrade. A new review or quota reservation does not mutate tracked source data; no review/usage/audit-event triggers are added.
- Scope reassignment advances old and new scope counters; ordinary rollback also rolls back the increment. A source TRUNCATE advances the global maintenance revision. The tracked source table/column list is validated on install.

## Conservative choices and limitations
- All material rows in the selected decision count, all organization policy/membership changes count, and any account credential/entitlement/licence/contract/grant changes count (including unrelated credentials in the same account). Required global product changes affect all relevant customers. Cross-tenant and unrelated workspace changes do not otherwise propagate. This deliberately favors new review over silently trusting obsolete authority.
- All changed columns count, not just ones currently consumed by policy. Identical-row updates do not count unless an existing trigger changes the stored row (e.g. updated_at). Review write receipts and actual usage counters are excluded.
- Revisions are internal, SELECT-only for service_role; trigger code is security-definer with a fixed search path and no exposed execution grant. Database owners remain trusted; privileged operations that disable triggers or replace/reset the revision table require separate operational controls. Revision counters must never be reset or pruned and need capacity/lock-contention measurements on a production-shaped database. New policy data sources must be explicitly enrolled.
- Concurrent committed mutations and their counters are read in one MVCC snapshot. A response is still a read-time observation, not an atomic runtime authorization; a change immediately after that snapshot may stale it. Time-driven changes continue to use existing read-time expiry/freshness checks. No external action/source verification, enforced external execution, short-lived permits, consumption, notification, or independent outcome assurance is introduced.

## Validation / installation order
- Isolated PostgreSQL CI: existing API migrations and review candidates through evidence review; then `enterprise-agent-input-revisions.review.sql`, `enterprise-agent-policy-binding.review.sql`, and the human-review candidate in its rollback tests.
- Regression tests cover policy, membership, claim, evidence reviewer, credential, licence, scope, entitlement, product and action change/reversal; stale write rejection, preserved receipts, fresh binding; no-op, rollback, unrelated product/tenant/decision, privilege restrictions. A separate two-connection CI test checks concurrent increments, rollback, restoration and scope reassignment.
- Production-shaped Frankfurt schema/grants, contention and migration security review are required before enabling any release flags. No production writes, deployments, or PoddleUS changes.
