# P0 Phase 10b — signed external action observations (review candidate)

This is the independent-source signature layer, **not an execution permit, deployed migration, or guarantee that a source tells the truth**. It follows monotonic input revisions and human review.

## Onboarding and protocol

1. An organization supplies its trusted source connector's **public** Ed25519 key (raw 32-byte public key, lowercase 64 hex characters). Its private key never leaves its server or secret manager. Super-admin selects the customer, Credentials → Signed action verifier, supplies source name and authority reference, and issues a dedicated Evidence Verification-only Bearer key. Copy the verifier ID and API key once. A source key cannot be shared across registrations; revoke and register a different key instead of rotating the credential in place. Provision all relevant verifiers **before** creating a policy binding, because registration changes the account revision.
2. The submitting agent uses a distinct credential, creates an API decision and calls `POST /v1/authorizations?view=policy`. The bound request includes authorization ID and policy binding digest. A customer routes those identifiers to the independent source connector, not its agent's asserted action details.
3. The source connector fetches the actual proposed action from its own trusted external system, extracts the exact action code, amount in minor units, currency and external reference, and computes SHA-256 over the **actual bytes of the action payload** using the agreed source serialization. The agent's submission and source need the same payload hashing convention; Poddle does not fetch or normalize source payloads. Do not copy the agent's reported hash/amount into a source observation.
4. Sign the UTF-8 bytes of compact JSON serialization (JavaScript JSON.stringify semantics, no whitespace between items, Unicode strings preserved, integer amount) of the following fixed array. UUIDs are lowercase; timestamp is canonical UTC milliseconds. Use a fresh UUID for the header, sign the same UUID, and retain the signed message and receipt in the source system.

```js
const message = JSON.stringify([
  "poddle.action_observation.v1",
  verifierId, requestId, authorizationId, bindingDigest,
  observedAt, sourceReference, observedAction.action_code,
  observedAction.amount_minor, observedAction.currency,
  observedAction.external_reference, observedAction.action_digest
]);
// Ed25519 sign UTF-8(message) using the connector's *private* key;
// encode the 64-byte signature as lowercase hex. Never send the private key.
```

5. POST to `https://api.poddleme.com/v1/action-verifications` using the verifier Bearer key, the signed Idempotency-Key, and JSON body containing authorization_id, binding_digest, observed_at, source_reference, observed_action (the five fields above) and signature_hex. The Edge Function validates, resolves the dedicated identity, verifies Ed25519, and calls the service-only database recording RPC. The RPC rechecks exact registered identity/key, tenant, policy snapshot, current agent scopes and licence, observation time, and quota. It derives matched/mismatch from exact observed action equality rather than trusting a verdict. One receipt per binding per verifier; a mismatching observation cannot be overturned by a second match. A match expires after five minutes; request a fresh binding to review again. Source observations cannot be submitted with an agent, generic evidence key, or claim reviewer credential.
6. Original agent retrieves `GET /v1/authorizations?view=policy&request_id=...`. The optional action_verification object returns current source match count, mismatch count and historical receipt count; no source signature, identity or raw observation. App My Approvals and Agent Workforce display this status, preventing further positive recommendations on a mismatch under the enabled flag. Human recommendations and source observations are separate requirements. Decision Trail includes immutable observation receipts; no source proof or execution status is invented.

## Security / release gate

- SQL uses a trusted service-role assertion only after Edge signature verification; SQL itself does not verify Ed25519. The service role remains trusted. The public API never exposes the privileged RPC. Deno tests sign with generated keys and reject wrong signatures, tampered fields, alternate credential IDs and request replay. Isolated PostgreSQL tests simulate the trusted Edge assertion and verify role/tenant isolation, match and mismatch, stale/expired state, quota/audit and monotonic revocation/reinstatement.
- The signature proves possession of the registered private key and integrity of the recorded statement. **It does not prove organizational independence, actual external action bytes, source truth, or action execution.** Customer must establish independent source control, obtain an authoritative action payload and protect the private key; no direct ERP connector or trusted-source attestation chain is implemented. No browser signer or private key entry; source servers integrate via OpenAPI.
- Source receipts are immutable and intentionally excluded from revision triggers. Verifier registration and key changes are revision sources. Legacy captured blockers remain historical, including EXTERNAL_ACTION_NOT_INDEPENDENTLY_VERIFIED; no blocker waiver or execution permission. A mismatch remains a historical blocker even if the signer is subsequently revoked. Time-based freshness and scope are rechecked at reads, not at actual external execution.
- Keep ENTERPRISE_AGENT_ACTION_VERIFICATION_ENABLED and all prerequisite production release flags off. Candidate SQL remains under docs; install in an isolated production-shaped Frankfurt database after Phase 10a and Phase 9. Verify real source integration, migration history, concurrency, complete policy parity and runtime revocation before positive permits. PoddleUS untouched.
