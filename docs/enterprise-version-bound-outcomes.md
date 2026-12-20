# Version-bound app outcomes in the enterprise API

**Review-only. No production deployment.** Frankfurt already implements `record_decision_outcome_measurement` and `record_decision_outcome_review`. These authenticated app RPCs require workspace owner/admin access, an approved lifecycle, the currently authorized immutable version, and matching decision material fingerprints. Measurements use the server-extracted committed metric snapshot and require a supporting evidence file or source reference. The review assesses the decision version; the existing review record does not attest each individual measurement or the exact set present at review time.

The Package C review candidate preserves that existing model rather than introducing a bearer-key outcome approval writer. Both the explicit Outcome Intelligence endpoint and the automatic unified response use the same metered, tenant- and product-scoped SQL projection. Governance Reporting also uses the same versioned review collection. The new SQL helpers are invoker functions with execute revoked from public, anon and authenticated roles. Direct customer reports and execution receipt reconciliation remain separate.

Every measurement and review returns `version_id`, `version_number` and `version_binding`. Binding states:
- `current_bound_version`: the original version's content hash is valid, matches the approved lifecycle and matches current app material.
- `historical_version`: a valid earlier/non-current version; no claim of present authorization.
- `not_currently_bound`: current lifecycle version but lost approval or the hash binding.
- `invalid_version`: missing, foreign or damaged version.
- `invalid_metric_snapshot`: the recorded metric snapshot is not the unique matching committed snapshot in the version.

Measurement snapshots are exposed only after the version fingerprint and exact snapshot match are checked, and only the documented metric fields are returned. This prevents a later target edit from relabeling historical performance. A review's `review_scope` is always `decision_version`, not an assertion that all metrics or observations were verified. No reviewer identity, evidence object, raw version content or execution permission is exposed by this new projection. The frontend distinguishes the historical/inconsistent states explicitly. The existing app writes and permissions are unchanged.

Outcome metric edits are now revision inputs for the candidate execution-governance controls, so changing a committed outcome target invalidates existing captured authorization inputs rather than silently reusing them.

Deployment order: validate the entire PR in a fresh Frankfurt-compatible database first; apply the updated Package C candidate transaction (including create-or-replace of the existing scoped reader), then the applicable later review candidates in the documented order. If updating an already installed input-revision candidate, add the metric trigger via a separately reviewed migration rather than re-running that non-idempotent candidate. Validate actual application ownership/adoption, historical records, and authorized version creation using an isolated customer-like tenant. The native app review flow depends on workspace owner/admin access; an API-origin draft is not automatically an approved app decision. A governed app adoption and lifecycle transition for account-only API records remains separate work. There is no change to PoddleUS.
