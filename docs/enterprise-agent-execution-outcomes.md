# P0 Phase 10d — bound execution-outcome receipts (review candidate)

Not live. Apply the updated Phase 10c review candidate (captures the verifier ID and public key immutably at issuance) before this candidate and the updated automatic-response candidate. Keep ENTERPRISE_EXECUTION_OUTCOMES_ENABLED off pending production-shaped isolated validation.

## Reporting
POST /v1/execution-outcomes, UUID Idempotency-Key. The original, currently entitled executor uses operation=report (Delegation of Authority); the exact historical registered verifier uses operation=observe (Evidence Verification), signing the UTF-8 compact JSON array:

`["poddle.execution_outcome.v1",verifier_id,request_id,permit_id,authorization_id,binding_digest,action_digest,outcome,result_digest,observed_at,source_reference]`

UUIDs lowercase; digests lowercase SHA-256 hex; outcome succeeded, failed or unknown; observed_at UTC ISO 8601 milliseconds; source_reference nonempty at most 500 characters; signature_hex lowercase 128 hex Ed25519. The result digest is an assertion about an external result, not the result bytes or evidence of actual execution timing. The source must retain authoritative external evidence; do not use placeholder digests. Source and executor are distinct and pinned by the consumed permit. Report even after permit expiry (the action itself may only have been authorized during the original window). A disabled permit-issuance feature does not itself prevent historical reporting; outcome reporting has its own gate and current credential/entitlement requirements.

Only consumed permits accept receipts. Exact binding, action, account and role checked, signatures verified in Edge, with append-only SQL receipts, replay protection, per-role cap of 20 distinct assertions and atomic role-specific usage and Decision Trail events. SQL tests simulate the trusted signature-verification result; Deno performs real generated-key signing and tamper tests. An unknown observation can later reconcile. A terminal executor report alone is unverified; a matching registered signed observation yields matched_signed_reports, not independently established truth. Different terminal outcome/digest pairs remain disputed; no overwrite or selective hiding. No execution grant, automatic retry, canonical measurement mutation or decision lifecycle transition.

## Reading
GET /v1/execution-outcomes?decision_id=UUID&limit=5 with active Outcome Intelligence scope; meter the usual read; tenant-owned consumed receipts only. When the automatic unified response flag is on and Outcome Intelligence is included, its existing data projection contains execution_outcomes without another usage reservation. The app-style renderer labels unknown, unobserved, unverified, matched and disputed states explicitly. No source public key, signature, permit token or raw result payload returned.

No actual external ERP connector, independent authoritative source onboarding, version-bound metric review, remediation workflow or target-system execution enforcement is deployed by this candidate. Evidence that two separately registered credentials agree does not prove organizational independence or completion. Resolve disputes through a separately designed human process without overwriting original receipts. Frankfurt and PoddleUS unchanged.
