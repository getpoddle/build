# Enterprise decision lifecycle — Phase 1 (review candidate)

This slice links an asynchronous War Room execution to an **existing, unencrypted, organization-owned application decision**. It deliberately does not create a workspace or change its owner, decision status, approval state, or customer entitlements. Existing standalone requests remain compatible.

## Example request
```json
{"question":"Assess this proposed decision","context":"Synthetic test context","decision_id":"12345678-1234-1234-1234-123456789abc"}
```
Submit to POST /v1/war-room with an organization API key scoped to both war_room and decision_ledger and a UUID Idempotency-Key. The queued response includes decision_id. GET /v1/session retrieves the completed result and the link when the requesting credential can still access that decision. The completed application Decision Trail gets a real agent_analysis event carrying the session reference and an advisory executive summary. No raw bearer secret or full agent transcripts are copied to the trail.

## Safety and compatibility
- Tenant resolution occurs inside SQL from the authorized key, never request account_id, organization_id or actor_id.
- Both scopes and active matching licence/contract are required at enqueue, worker claim and trail publication. Encrypted decisions are excluded.
- The database transaction creates the job, session and link atomically. Duplicate request IDs remain rejected.
- A linked decision deleted while queued must not be reinterpreted as a standalone job; decision_link_requested remains true.
- Service-only linked enqueue RPC. Session reads require existing War Room access; the decision ID is disclosed only if Decision Ledger access currently exists.
- A completed analysis is not authorization, evidence verification or a human decision.
- Client/app compatibility: existing snapshot logic is not fed an automatic recommendation. Advisory summary and session reference are stored in the existing audit trail.
- Deploy migration before changing the Edge Function; only Frankfurt after release approval.

## Required isolated, production-shaped integration tests
1. Create two isolated organizations, each with a genuine fixture member/owner, active contract, active matched licence, a non-encrypted decision, and API keys. Include an encrypted decision. Use synthetic data.
2. With both scopes, enqueue a linked request; verify one job, one session, linked decision ID, exactly one metered request. Reject duplicate request ID.
3. Reject foreign, nonexistent, encrypted decision identifiers, and keys with only War Room scope. Confirm no job, usage increment or trail change.
4. Revoke ledger scope after enqueue; verify linked job cannot be claimed. Repeat for suspended licence and revoked key. Delete the linked decision before claim; verify it cannot be claimed as standalone.
5. For a valid claimed job, finish synthetic synthesis; verify exactly one agent_analysis event in the same workspace and no changes to decision status, approvals, ownership or existing entitlements. Retry finish with same claim; verify event not duplicated.
6. Revoke ledger scope after claim; verify no trail publication and session read does not disclose decision_id. Verify another tenant cannot retrieve session.
7. Verify standalone enqueue, claim, completion and session retrieval retain previous behavior. Check anon/authenticated have no execute access to the linked RPC and can't write sessions.
8. Test application trail rendering with legitimate organization user, and ensure cross-tenant access fails. Confirm existing encrypted workspace behavior unchanged.

## Next slices
API-native decision registration must resolve the app's non-null human workspace owner and organization-membership guard without pretending an API key is a human or granting super-admin privileges. Design an explicit organization/service identity and accountable human assignment model, or a governed registration path with explicit nominated owner; no synthetic ownership bypass. Preserve app/API visibility, invitation-only app access, and distinct API contract entitlements. Then connect Quick Analysis, add consolidated decision retrieval, policy authorization/escalation, outcomes, and durable webhooks. Developer playground should offer automatic polling with a short-lived test key, never a production credential.

## Status
Source candidate only. Local request-contract tests pass under Node's TypeScript runtime with a Deno.test harness. Database migration/real worker/application and tenant isolation tests above remain release blockers. No deployment or production schema changes in this phase.
