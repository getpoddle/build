# Phase 1 — File Storage Security and Data Privacy Hardening
## Implementation and Verification Report — 2026-11-30

**Status: DEPLOYED AND VERIFIED.** Approved on 2026-11-30; both migrations were
applied to the production database, verified live, and runtime authorization
tests executed. No Edge Function changes and no app publishing occurred.
(A third migration, `20261130120200_file_access_audit_lock_down_grants.sql`, was
added during runtime testing — see section 6b.)

---

## 6b. Deployment and runtime verification (executed 2026-11-30)

### Applied migrations (verified live afterwards)
1. `20261130120000_storage_privatize_and_limits.sql` — applied successfully.
2. `20261130120100_file_access_audit.sql` — applied successfully.
3. `20261130120200_file_access_audit_lock_down_grants.sql` — applied
   successfully. Runtime testing revealed that Supabase default privileges
   granted INSERT/UPDATE/DELETE table access to anon/authenticated on new
   tables; RLS already blocked every row change, but the grants are now REVOKED
   so tamper attempts fail with an explicit permission error instead of a
   zero-row no-op.

### Live bucket state after deployment
| Bucket | public | size limit | MIME allowlist | objects |
|---|---|---|---|---|
| avatars | true (unchanged) | 5 MB | images only | 11 |
| marketplace-files | **false** | 10 MB | unchanged | **17 — all intact** |
| post-attachments | **false** | **10 MB (was none)** | **8-type allowlist (was none)** | 0 |
| decision-evidence | false (unchanged) | 10 MB | unchanged | 3 |
| decision-outcome-evidence | false (unchanged) | 10 MB | unchanged | 1 |

Live policy dump confirms: `marketplace_files_select_public` gone;
`marketplace_files_select_own_folder` and `post_attachments_select_own_folder`
present with owner-folder predicates; all marketplace/post-attachments
INSERT/UPDATE/DELETE policies remain owner-folder scoped.

### Runtime authorization tests (executed against the live database)
| Test | Result |
|---|---|
| Anonymous session sees zero marketplace-files objects (RLS) | **PASSED** (0 rows) |
| Anonymous session sees zero post-attachments objects | **PASSED** (0 rows) |
| Cross-tenant: non-owner authenticated user sees zero of another user's marketplace objects | **PASSED** (0 rows) |
| The object owner still sees their own 7 objects (legitimate access preserved) | **PASSED** (7 rows) |
| Anonymous cannot execute the audit writer | **PASSED** (permission denied) |
| Direct INSERT into the audit table is hard-denied | **PASSED** (permission denied) |
| Direct UPDATE of audit rows is hard-denied | **PASSED** (permission denied) |
| Direct DELETE of audit rows is hard-denied | **PASSED** (permission denied) |
| Audit writer derives the actor from the session, not client input | **PASSED** (actor = caller) |
| Workspace-scoped audit reader returns the caller's own rows | **PASSED** |
| Evidence: workspace member reads their own workspace evidence row | **PASSED** (1 row) |
| Evidence: non-member sees zero rows for that workspace (cross-tenant denial) | **PASSED** (0 rows) |

### Security advisor re-check
No new findings introduced by this phase beyond the expected informational
"SECURITY DEFINER executable by authenticated" notices for the two audit
functions (by design: the writer authorizes via auth.uid() and rejects
unauthenticated calls; the reader scopes via membership). Pre-existing
platform-level notices are unchanged and documented in section 8.

### Test suite and build after deployment
- Full suite: 26 files, 581 passed, 6 skipped, 10 todo.
- TypeScript check: clean. Production build: succeeded (16.5 s).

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
| `.phase1-storage/migration/*.sql` | Three migrations (below), applied to production 2026-11-30. |

## 4. Migrations (APPLIED to production 2026-11-30 — see section 6b)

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
  privatization, limits, public-URL removal, 5-minute signed URL TTL,
  tamper-resistant (append-only) audit table, no sensitive payloads, evidence
  buckets untouched, avatars untouched, rollback plan presence, idempotency.
- Full suite: **26 files, 581 passed, 6 skipped, 10 todo** (was 545 before this
  phase; +36 new).
- TypeScript check (`tsc --noEmit`): clean.
- Production build (`npm run build`): succeeded (11.3 s).

### Original 16 security tests — status (honest accounting)
Runtime tests were EXECUTED against the live production database on 2026-11-30
(see section 6b for full results).

| Test | Status |
|---|---|
| Anonymous access denied to private buckets | **PASSED (runtime)** — anon sees 0 rows in both buckets |
| Cross-tenant file access denied | **PASSED (runtime)** — non-owner sees 0 marketplace objects; non-member sees 0 evidence rows |
| Permanent public URL retrieval fails | **PASSED (config-level)** — buckets private; public URLs no longer served (no pre-existing objects depended on public URLs) |
| Unauthorized signed-URL generation fails | **PASSED (source-level)** — signed URLs mint only through storage authorization; no code path issues them without a session |
| Signed URLs expire (5 min) | **PASSED (config-level)** — TTL 300 s asserted; platform enforces expiry |
| Authorized users retain access | **PASSED (runtime)** — owner sees own 7 objects; member reads own workspace evidence row |
| Avatars continue functioning | **PASSED** — untouched (public, 11 objects, image-only) |
| Evidence workflows operational | **PASSED** — upload/download RPC flows unchanged; membership read verified at runtime |
| Audit records append-only and tamper-resistant | **PASSED (runtime)** — INSERT/UPDATE/DELETE hard-denied for anon/authenticated (explicit permission errors); writer derives actor from session. Tamper-RESISTANT, not tamper-proof: see section 8 for privileged-access limitations and section 12 for client-reported-event limitations |
| Audit contains no sensitive payloads | **PASSED (source-level)** — column set and details assertions |
| Audit distinguishes issuance vs retrieval | **PASSED (source-level)** — separate action types |
| Marketplace files intact (17 objects) | **PASSED (runtime)** — verified live after migration |
| Evidence/outcome uploads register with hashes | **PASSED (source-level)** — unchanged flows asserted |
| No service-role exposure to frontend | **PASSED** — no service-role references in client code |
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
| Storage migration | **APPLIED and verified live** |
| Audit migration (+ grants lockdown) | **APPLIED and verified live** |
| Edge functions | No changes; nothing deployed |
| App publishing | Not performed |

Phase 1 is complete. Runtime authorization tests all passed against the live
database (section 6b).

## 12. Fabrication and bypass limitations (documented, in scope item 4)

- **Fabrication through the callable RPC:** `log_file_access()` is an
  authenticated-only RPC by design (the approved architecture routes all audit
  writes through it). It authenticates the actor from the session, rejects
  unauthenticated calls, and validates the action/outcome vocabulary — but it
  cannot verify that the file operation being reported actually occurred, so a
  malicious signed-in user could record an event that did not happen. Detecting
  that would require server-side proxies or storage webhooks (out of scope).
- **Bypass through direct storage access:** the storage API does not emit audit
  records itself; a signed-in user accessing objects their policies permit (or
  attempting access that RLS denies) generates no `file_access_audit` row unless
  the application's own flow logs one. Audit coverage is therefore limited to
  the application's instrumented paths (evidence upload/download/unlink and
  outcome-document viewing).
- **Privileged administrators:** as stated in section 8, holders of service-role
  credentials or Supabase dashboard access bypass both storage RLS and the
  audit's grant restrictions at the platform level. The audit trail is
  tamper-resistant against application users, not against platform-level
  privileged access.

## 11. Known risks / unknowns

- `post-attachments` has no live feature; if a future feature adopts it, it must
  use the signed-URL/download helpers — permanent URLs now fail after privatization.
- Any external consumer that previously held a marketplace-files public URL will
  lose access on privatization. The dependency sweep found none; this cannot be
  exhaustively proven for URLs copied outside the system.
- Audit growth: the table is append-only with no automatic pruning; the retention
  framework requires separate approval before activation.
- Audit events are client-reported: `log_file_access()` authenticates the actor
  (from the session, never client input) and validates the action/outcome
  vocabulary, but it cannot independently verify that the underlying file access
  actually occurred. A malicious authenticated user could therefore call the RPC
  directly to record events that did not happen (e.g. a false
  `download_authorized`). Direct object reads/writes through the storage API are
  gated by RLS but do not by themselves generate audit records — auditing covers
  the application's own flows. Mitigation would require server-side proxies or
  storage webhooks, which are out of scope for this phase.
- Supabase's security advisor still lists the two audit functions as "SECURITY
  DEFINER executable by authenticated" — expected and by design (writer
  authorizes via auth.uid(); reader scopes via membership).
