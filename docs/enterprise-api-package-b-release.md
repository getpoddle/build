# Enterprise API release: Package A + B

## Deployment gate
Both Frankfurt and US lack the Package A API foundation as of the read-only inspection on 2026-12-14. Do not enable either history endpoint until the intended production project is explicitly selected. Do not migrate customer data as part of this release.

1. Back up the selected database and review migration history.
2. Apply the repository's 20261213*_enterprise_api_*.sql migrations in lexical order, after checking dependencies and existing objects. Do not blindly replay unrelated historical migrations.
3. Apply 20261214120000_enterprise_api_decision_trail.sql.
4. Verify service_role SELECT on source tables, EXECUTE on authorization/reservation/history functions, and absence of anon/authenticated history EXECUTE. Run database advisors.
5. Deploy the two history edge functions with verify_jwt=false as configured; opaque credentials are validated in the handlers. Keep both feature flags off.
6. Review customer disclosure of recorded claim statements, assumptions, challenges, rebuttals, source references, approval notes and recommendations. No raw event payloads, storage paths, document downloads or private model reasoning are included.
7. In a controlled test tenant, configure organization binding, active contract, active licence, independent product entitlements, quota/rate and scoped key. Mark only tested products runtime-ready and enabled. Enable the corresponding runtime flag. Test positive and negative paths, including suspension and revocation.
8. Rollback: disable ENTERPRISE_DECISION_TRAIL_API_ENABLED and ENTERPRISE_DECISION_REPLAY_API_ENABLED, disable both catalogue products and revoke affected credentials. Preserve metering and audit records.

## Customer API
GET /functions/v1/enterprise-api-decision-trail?decision_id=UUID&offset=0&limit=100
GET /functions/v1/enterprise-api-decision-replay?decision_id=UUID&offset=0&limit=100

Authorization: Bearer <issued opaque API key>

Both endpoints require an active matching licence, contract and product scope. Each authorized lookup consumes one request, including missing/foreign decision lookups. Each collection is independently paginated using the same offset and limit (1–100, offset 0–100000); continue until all collections are shorter than the limit. Offset pagination is not a consistent snapshot during concurrent edits. Replay returns recorded snapshots, not arbitrary point-in-time reconstruction.

200: structured history; 400: invalid input; 401: malformed credential; 404: unavailable decision or authorization; 405: unsupported method; 429: quota/rate exhausted; 503: disabled or unavailable service.

Keep credentials server-side. Never send a service-role key to customers.

## Scope
Only Decision Trail and Decision Replay are implemented in Package B. Other governance catalogue entries must remain unavailable until their own runtime implementations and validation are complete. Existing War Room/Synthesis commercial configuration is unchanged.
