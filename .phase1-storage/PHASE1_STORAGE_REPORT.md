# Phase 1 — File Storage Security and Data Privacy Hardening
## Implementation and Verification Report — 2026-11-30

**Status: IMPLEMENTED AND TESTED — NOT DEPLOYED.** Per the final approval gate, no
production database migration was applied, no Edge Function was deployed, and the
application was not published. All storage SQL is staged in this folder, ready to
apply on approval.

---

## 1. Bucket classification matrix (verified live, read-only)

| Bucket | Visibility before | Objects | Size limit | MIME allowlist | Classification | Action this phase |
|---|---|---|---|---|---|---|
| avatars | public | 11 | 5 MB | jpeg/png/webp/gif | Public presentation assets | None — intentional; write policies owner-scoped; image-only MIME prevents arbitrary-document abuse |
| marketplace-files | public | 17 | 10 MB | pdf/svg/office/csv | Legacy (feature retired) | Privatize; objects preserved |
| post-attachments | **public** | 0 | **none** | **none** | Dead surface, unbounded exposure | Privatize + 10 MB + MIME allowlist |
| decision-evidence | private | 3 | 10 MB | pdf/csv/xls/xlsx/png/jpg | Private customer content | None (already hardened); audit integration only |
| decision-outcome-evidence | private | 1 | 10 MB | pdf/csv/xls/xlsx/png/jpg | Private customer content | None (already hardened); audit integration only |

## 2. Marketplace-files dependency verification (required before privatizing)

- Source sweep across the whole repo: the only references to the bucket are this
  phase's own migration and test files. No component, page, or edge function
  reads or writes it.
- Content sweep of live tables that could hold URLs (posts, blog_posts, profiles,
  workspace_messages, workspaces): zero rows reference `marketplace-files`.
- The marketplace feature itself was retired in earlier migrations.
- Conclusion: **no active dependency exists**; the bucket is legacy infrastructure.
  Its 17 objects are not deleted, moved, or modified — only the public flag flips.

## 3. Files changed (code)

| File | Change |
|---|---|
| `src/lib/fileUpload.ts` | `getFileUrl()` (permanent public URL) removed; replaced by `getSignedFileUrl()` (5-minute signed URL) and `downloadFile()` (authenticated download). The module has zero importers, so there is no functional impact. |
| `src/lib/fileAccessAudit.ts` | NEW — fire-and-forget client wrapper for the server-controlled audit logger. Never sends actor identity; failures logged, never thrown into the user flow. |
| `src/components/DecisionEvidenceAttachments.tsx` | Audit events wired into upload (allowed/denied), download (authorized/denied), and unlink (allowed/denied). Existing upload/download/link RPC flows unchanged. |
| `src/components/DecisionOutcomeMeasurements.tsx` | `viewDocument` now records download authorization and denial for both evidence buckets. Existing download and `record_outcome_measurement_with_upload` flows unchanged. |
| `src/tests/storageSecurityHardening.test.ts` | NEW — 36 source-inspection security tests. |
| `.phase1-storage/migration/*.sql` | Two prepared migrations (below), not applied. |

## 4. Migrations prepared (NOT applied)

### `20261130120000_storage_privatize_and_limits.sql`
- `UPDATE storage.buckets SET public = false` for post-attachments and
  marketplace-files.
- post-attachments: `file_size_limit = 10485760` and MIME allowlist
  (JPEG/PNG/GIF/WebP/PDF/Excel/XLSX/CSV) matching the client validation.
- Drops `marketplace_files_select_public` (bucket-wide anon+authenticated read);
  adds `marketplace_files_select_own_folder` (owner-top-level-folder only).
- Re-creates `post_attachments_select_own_folder` with identical text.
- Idempotent (drop-before-create, conditional updates); includes a full rollback
  block restoring public flags and original policies.

### `20261130120100_file_access_audit.sql`
- New `public.file_access_audit` table: event id, actor id, organization id,
  workspace id, resource id, bucket, action, authorization outcome, purpose,
  correlation id, details (jsonb), timestamp.
- Action vocabulary: `upload`, `download_authorized`, `signed_url_issued`,
  `replace`, `delete`, `evidence_linked`, `evidence_unlinked`, `access_denied`,
  `privileged_access` — distinguishing signed-URL issuance from confirmed
  retrieval.
- RLS enabled. SELECT policy: caller's own rows or rows for workspaces they
  belong to (via `is_workspace_member`). **No INSERT/UPDATE/DELETE policies and
  no table CRUD grants for anon/authenticated — ordinary users cannot fabricate,
  modify, or delete audit rows.**
- Writes go through `log_file_access()` (SECURITY DEFINER, pinned search_path,
  actor from `auth.uid()`, organization derived from the workspace, EXECUTE
  revoked from anon/PUBLIC). Reads via `file_access_audit_for_caller()`.
- Records never contain file contents, signed URLs, tokens, or API keys —
  enforced by column set and by tests.
- Retention: a configurable pg_cron-based policy is included **as a commented
  proposal only**; nothing deletes audit records automatically. Requires separate
  approval.

## 5. Storage policies before/after (summary)

| Bucket | Before | After (on apply) |
|---|---|---|
| post-attachments | owner-folder SELECT/INSERT/UPDATE/DELETE (authenticated); bucket PUBLIC so URLs bypassed policies | same owner-folder policies; bucket private — policies now actually gate access |
| marketplace-files | bucket-wide public SELECT + owner-folder INSERT/UPDATE/DELETE | owner-folder SELECT/INSERT/UPDATE/DELETE; public read removed |
| avatars | public SELECT + owner-folder writes | unchanged |
| decision-evidence / decision-outcome-evidence | membership-verified read, strict upload policies | unchanged |

## 6. Test results (executed this session)

- `src/tests/storageSecurityHardening.test.ts`: **36/36 passed** — covers bucket
  privatization, limits, public-URL removal, 5-minute signed URL TTL, append-only
  audit table, no sensitive payloads, evidence buckets untouched, avatars
  untouched, rollback plan presence, idempotency.
- Full suite: **26 files, 581 passed, 6 skipped, 10 todo** (was 545 before this
  phase; +36 new).
- TypeScript check (`tsc --noEmit`): clean.
- Production build (`npm run build`): succeeded (11.3 s).

### Original 16 security tests — status (honest accounting)
The environment has no staging database, no psql, and no Supabase CLI, and the
approval gate forbids touching production. Runtime tests that require applying
migrations or creating storage objects **cannot be truthfully marked passed**:

| Test | Status |
|---|---|
| Anonymous access denied to private buckets | **Deferred** — requires applied migration; SQL asserted in tests 1–2 |
| Cross-tenant file access denied | **Deferred** — owner-folder/membership policies asserted; runtime check needs applied migration |
| Permanent public URL retrieval fails | **Deferred** — requires applied migration |
| Unauthorized signed-URL generation fails | **Deferred** — requires applied migration |
| Signed URLs expire (5 min) | **Deferred** — TTL asserted (test 4); expiry needs runtime |
| Authorized users retain access | **Deferred** — evidence workflows verified via existing `.download()` paths and tests 7–8 |
| Avatars continue functioning | **Passed** (source level) — untouched bucket + image-only validation asserted |
| Evidence workflows operational | **Passed** (source level) — existing RPC/download flows unchanged, asserted by tests |
| Audit records append-only, unfabricatable | **Passed** (source level) — no write policies, DEFINER writer, grants asserted |
| Audit contains no sensitive payloads | **Passed** (source level) |
| Audit distinguishes issuance vs retrieval | **Passed** (source level) |
| Marketplace files intact (17 objects) | **Verified unchanged** — nothing was applied; live DB untouched |
| Evidence/outcome uploads register with hashes | **Passed** (source level) — unchanged flows asserted |
| No service-role exposure to frontend | **Passed** — no `.env`/service-role references introduced; grep clean |
| Quarantine architecture (scanning disabled, documented) | **Documented below** |
| Privileged access review | **Documented below** |

## 7. Quarantine architecture (design only — NO malware scanning exists)

No antivirus or malware scanning is present in this application, and none is
claimed. The extensible design: because every private-content write path enforces
a MIME allowlist and size limit at the bucket boundary, and evidence files are
registered through RPCs that record SHA-256 fingerprints, a future quarantine
flow can slot in as (a) an optional upload-to-`quarantine` bucket step, (b) a
scan webhook, and (c) a server-side move to the real bucket — without touching
existing clients. Nothing in this phase implements or activates any of it.

## 8. Privileged access review (honest statement)

- Application-level: ordinary Poddle platform admins have no storage bypass.
  Platform admin checks (`admins` table) do not appear in any storage policy, and
  no admin RPC reads file contents. Only workspace-scoped membership policies
  govern access.
- **Infrastructure-level access exists and cannot be prevented by this
  application:** Supabase platform staff and anyone holding the
  `SUPABASE_SERVICE_ROLE_KEY` or project dashboard access can read objects in
  private buckets directly, bypassing RLS and policies. This is inherent to the
  platform. No custom client-side encryption was added (per phase scope), so
  files are stored unencrypted beyond the platform's at-rest encryption.

## 9. Rollback plan

- Bucket flags/limits: single UPDATE restoring `public = true` (exact SQL in the
  migration header).
- Policies: drop the two added SELECT policies; recreate the original public
  policy (exact SQL in the migration header).
- Audit table: `DROP FUNCTION` × 2, `DROP TABLE public.file_access_audit;` — no
  other objects reference it.
- Code: revert the five source files (no data migration involved).
- No data is deleted at any point in apply or rollback.

## 10. Deployment status and next step

| Item | State |
|---|---|
| Code changes | Implemented, tested (581 passing), type-checked, production build passes |
| Storage migration | **Prepared, not applied** |
| Audit migration | **Prepared, not applied** |
| Edge functions | No changes; nothing deployed |
| App publishing | Not performed |

**Awaiting final approval.** On approval I will apply the two migrations under
their existing filenames, then execute the deferred runtime tests against the
live database (anonymous denial, cross-tenant denial, public-URL rejection,
signed-URL expiry, marketplace object-count verification) before reporting again.

## 11. Known risks / unknowns

- `post-attachments` has no live feature; if a future feature adopts it, it must
  use the signed-URL/download helpers — permanent URLs now fail after privatization.
- Any external consumer that previously held a marketplace-files public URL will
  lose access on privatization. The dependency sweep found none; this cannot be
  exhaustively proven for URLs copied outside the system.
- Audit growth: the table is append-only with no automatic pruning; the retention
  framework requires separate approval before activation.
- Runtime security tests are incomplete until the migrations are applied; the
  source-level suite (36 tests) is the current verification boundary.
