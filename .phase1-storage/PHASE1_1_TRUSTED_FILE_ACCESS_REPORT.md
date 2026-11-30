# Phase 1.1 — Trusted File Access and Audit Integrity — Implementation Report

Status: implementation complete. **Paused before production lockdown and publishing, per approval gate.**
All authoritative statements in this report use technically accurate language. No audit mechanism is
described as "tamper-proof"; audit records are *tamper-evident through layered server-side controls*, not
immune to platform-level compromise.

## 1. Applied database migration

- `.phase1-storage/migration/20261130140000_backend_only_audit_writer.sql` — **APPLIED to production.**
  - Adds `origin` to `file_access_audit` (`server_verified` | `client_telemetry`, CHECK-enforced).
  - Adds `retrieval_observed` action.
  - Drops `log_file_access()`; creates `log_file_access_client_telemetry()` (authenticated-callable,
    forces `origin='client_telemetry'`) and `log_file_access_backend()` (requires non-null actor, accepts
    only `server_verified`, EXECUTE granted to `service_role` only).
  - Recreates `file_access_audit_for_caller()` unchanged.
  - Verified live: backend writer `execute_roles: []` for client roles (service_role-only); telemetry
    writer `execute_roles: ["authenticated"]`.
- `.phase1-storage/migration/20261130140100_storage_deny_direct_confidential_download.sql` — **PREPARED,
  NOT APPLIED.** Drops the two direct-read SELECT policies on `decision-evidence` /
  `decision-outcome-evidence`. Rollback: recreate them from the Phase 1 migration (statements preserved
  there). Applying it is the next gate.

## 2. Deployed Edge Function

- `supabase/functions/file-access-gateway/index.ts` — deployed as `file-access-gateway`
  (`verify_jwt = true`). Not yet exercised through a live signed-in download.

## 3. Changed application files

- `src/lib/fileGateway.ts` (new): session-token call to the gateway; Content-Type branching so a binary
  success returns `{ ok, mode: 'stream', blob }` without JSON parsing; `gatewayDownload()` returns the
  streamed blob directly.
- `src/lib/fileAccessAudit.ts`: RPC target renamed to `log_file_access_client_telemetry`; fire-and-forget
  semantics unchanged; writes non-authoritative telemetry rows.
- `src/components/DecisionEvidenceAttachments.tsx`: `openFile` downloads via `gatewayDownload`;
  upload/registration flow untouched.
- `src/components/DecisionOutcomeMeasurements.tsx`: `viewDocument` downloads via `gatewayDownload` with
  the record id passed for the registration-match check; upload/registration flow untouched.
- `src/tests/storageSecurityHardening.test.ts`: two stale assertions updated to the gateway routing.
- `src/tests/storageGatewaySecurity.test.ts` (new): 27 source-inspection tests (backend writer
  service_role-only, telemetry forced origin, gateway bucket allowlist / canonical path / membership /
  registration checks, signed-URL vs retrieval distinction, verify_jwt, uploads preserved, avatars
  untouched). All pass.

## 4. Verification results

- Full test suite: **611 passed, 6 skipped, 10 todo — 0 failures** (27 files).
- Production build (`npm run build`): **passes.**
- Type check (`tsc -b`): reports 5 pre-existing TS6133 unused-variable errors in files untouched by this
  phase (`CreateWorkspace.tsx`, `admin/EnterpriseCommercial.tsx`, `Auth.tsx`, `GuestHome.tsx`); none in
  Phase 1.1 files, and `vite build` succeeds. Left untouched per "no unrelated refactoring".
- Live security posture check confirms the backend audit writer is callable by no client role, and the
  telemetry writer by `authenticated` only.

## 5. Change manifest (for the `getpoddle/build` repository)

Phase 1 files (already listed in the Phase 1 report) plus Phase 1.1:

```
.phase1-storage/migration/20261130140000_backend_only_audit_writer.sql        (applied)
.phase1-storage/migration/20261130140100_storage_deny_direct_confidential_download.sql (prepared)
supabase/functions/file-access-gateway/index.ts
supabase/config.toml                                                          (one entry added)
src/lib/fileGateway.ts
src/lib/fileAccessAudit.ts
src/components/DecisionEvidenceAttachments.tsx
src/components/DecisionOutcomeMeasurements.tsx
src/tests/storageSecurityHardening.test.ts
src/tests/storageGatewaySecurity.test.ts
```

No GitHub file or migration history was overwritten. This workspace is not a Git repository and cannot
push to GitHub; the manifest above is the authoritative list for the remote `getpoddle/build` sync.

## 6. Outstanding limitations (accurate language)

- Audit rows written through `log_file_access_client_telemetry` are **user-reported by design**
  (`origin='client_telemetry'`); they are non-authoritative and self-describing via the origin column.
- Authoritative (`server_verified`) records depend on the Supabase platform: a platform-level compromise
  or a holder of the service-role key can bypass the gateway and its audit writes. Records are tamper-
  evident through layered controls, not tamper-proof.
- Preview/signed-URL retrieval for the 5-minute TTL window is not server-observed; only issuance is
  recorded.
- Direct client downloads from the two confidential buckets remain possible until the prepared lockdown
  migration is applied; that gate is intentionally awaiting approval.
- Publishing the application is required for the gateway-routing frontend to take effect in production.
- The gateway has been deployed but not yet exercised end-to-end through a signed-in download; the
  lockdown migration should only be applied after that verification, per the approved sequencing.

## 7. Paused items (awaiting your approval)

1. Apply `20261130140100_storage_deny_direct_confidential_download.sql` (closes the direct-download
   bypass) — only after a verified gateway download in production.
2. Publish the application to activate the gateway-routing frontend.
3. Phase 2.
