# P0 / Phase 7 — evidence review candidate

This slice adds separate registered reviewer credentials and content-bound attestations to API-origin decisions. It does NOT turn an attestation into verified truth, a canonical claim status, a binding approval, or an execution permit. Separation is enforced at credential level; customer governance must establish real reviewer independence and source trust before binding policy can consume these records.

## Test-only installation and rollout
The SQL in `docs/enterprise-evidence-reviews.review.sql` is a review candidate (not an automatically applied production migration). CI applies it after the PR 30 orchestration and agent migrations using the isolated fixture. After CI and production-shaped isolated Frankfurt tests pass, generate the migration via Supabase CLI and run advisors before rollout. Keep `ENTERPRISE_EVIDENCE_REVIEWS_ENABLED` absent/false everywhere until that validation and deployment are approved. Preserve the existing read-only evidence verification route.

## Workflow (server-side)
1. An existing super-admin calls the credential issuance Edge Function using their authenticated app session, with account_id, expires_at, products: ["evidence_verification"], and reviewer: {name, authority_reference}. The new credential can only review evidence. Store its returned secret securely. Do not send it to the submitting agent or expose it in the browser. Revoke a departing reviewer key and issue a new credential; no rotation from a submission key.
2. Submitter creates a governed decision with evidence claims. The reviewer retrieves GET /v1/evidence-verification?decision_id=UUID&claim_id=UUID to inspect the claim and current digest.
3. POST to the same URL with a fresh UUID Idempotency-Key and JSON {claim_digest, verdict, source_reference, rationale}. Verdict is supported, contradicted or inconclusive. The reviewer must compare the evidence against an independently accessible source; Poddle does not fetch or certify the source in this slice.
4. GET returns up to 20 recent attestations and whether each matches the current claim row. Claim changes invalidate the match; all records stay historical. Retrieval and submissions consume the existing evidence_verification quota. A stale digest or duplicate returns 409. Authorization is rechecked on every request.
5. The canonical Decision Trail gets a review event, with registered credential and reviewer identity; the original claim status and decision lifecycle do not change.

## Release gates still outstanding
- Reviewer provisioning and listing in Super Admin and the developer portal claim/review form are included as source candidates. Confirm restricted test credential use and production-shaped runtime UI behavior.
- Independent source verification adapters or trusted human attestation and proof of role independence beyond separate keys; version-binding policy evaluator, conflict handling and expiry; binding approvals; execution permits and revocation.
- Isolated Frankfurt migration history, actual grants/RLS and trigger behavior, source and claim changes, suspended/revoked credential, app behavior, and live integration. Do not deploy from this candidate or enable the feature before these checks. No change to PoddleUS.
