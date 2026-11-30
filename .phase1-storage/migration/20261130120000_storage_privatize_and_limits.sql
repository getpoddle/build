-- ============================================================================
-- Phase 1 — File Storage Security: privatize post-attachments and marketplace-files
-- Prepared 2026-11-30. NOT YET APPLIED — requires final approval.
-- Apply with: mcp__supabase__apply_migration (filename: 20261130120000_storage_privatize_and_limits.sql)
-- ============================================================================

/*
# Phase 1 — File Storage Security: privatize post-attachments and marketplace-files

1. Summary
This migration closes two public-exposure findings from the Phase 1 storage audit:

- `post-attachments` (0 objects, dead feature surface): switched from public to
  private, and given the same 10 MB size limit and MIME allowlist the upload
  module already validates client-side (JPEG, PNG, GIF, WebP, PDF, legacy Excel,
  XLSX, CSV).
- `marketplace-files` (17 legacy objects, marketplace feature retired): switched
  from public to private. Objects and their metadata are NOT deleted, moved, or
  modified — only the bucket flag flips. Owner-scoped write policies are
  untouched. The bucket-wide public read policy is dropped and replaced with an
  owner-folder SELECT policy, so only the owner of an object's top-level folder
  can read it through policies.

2. Modified tables
- `storage.buckets`: `public` flag set to false for both buckets;
  `file_size_limit` and `allowed_mime_types` set on post-attachments.
- `storage.objects` policies: "marketplace_files_select_public" (anon +
  authenticated, bucket-wide) dropped; "marketplace_files_select_own_folder"
  added. Post-attachments owner-folder policies kept unchanged.

3. Security changes
- RLS is already ENABLED on storage.objects (platform default); no RLS toggles.
- Public (anon) read access removed from both buckets. Previously ANY person
  holding a URL could fetch marketplace files and any post-attachment
  permanently; after this migration, reads require an authenticated session
  whose user id matches the object's top-level folder, or a short-lived signed
  URL generated for an authorized user.

4. Rollback
-- Restore public visibility (full inverse of the flag change):
UPDATE storage.buckets SET public = true WHERE id IN ('post-attachments','marketplace-files');
-- Remove limits (optional, only if reverting to the pre-migration config):
UPDATE storage.buckets SET file_size_limit = NULL, allowed_mime_types = NULL WHERE id = 'post-attachments';
-- Restore public marketplace read:
DROP POLICY IF EXISTS "marketplace_files_select_own_folder" ON storage.objects;
CREATE POLICY "marketplace_files_select_public"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'marketplace-files');
-- Drop the added policy if reverting post-attachments SELECT (original text is identical):
DROP POLICY IF EXISTS "post_attachments_select_own_folder" ON storage.objects;
CREATE POLICY "post_attachments_select_own_folder"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'post-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);

5. Important notes
1. No object data is touched. The 17 marketplace objects remain byte-identical
   and keep their metadata.
2. Idempotent: DROP POLICY IF EXISTS before each CREATE; the bucket UPDATE only
   fires when the flag is still true; the limits UPDATE only fires while the
   limits are still missing. Safe to re-run under the same filename.
3. Avatars and the two evidence buckets are NOT touched by this migration.
4. Verified before preparation: no application code, published content row, or
   stored URL references the marketplace-files bucket (source grep across the
   repo returned only this migration's own mentions; content sweep across
   posts, blog_posts, profiles, workspace_messages and workspaces returned
   zero matches). The marketplace feature itself was retired in earlier
   migrations; this bucket is legacy infrastructure.
*/

-- ── 1. Bucket flags and limits ─────────────────────────────────────────────

UPDATE storage.buckets SET public = false
WHERE id IN ('post-attachments', 'marketplace-files') AND public = true;

UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY[
      'image/jpeg','image/png','image/gif','image/webp',
      'application/pdf',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv'
    ]
WHERE id = 'post-attachments'
  AND (file_size_limit IS NULL OR allowed_mime_types IS NULL);

-- ── 2. Storage policies ────────────────────────────────────────────────────

-- Marketplace: remove the bucket-wide public read (anon + authenticated).
DROP POLICY IF EXISTS "marketplace_files_select_public" ON storage.objects;
DROP POLICY IF EXISTS "Public can view marketplace files" ON storage.objects;

CREATE POLICY "marketplace_files_select_own_folder"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'marketplace-files'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Post-attachments: keep the live owner-folder SELECT policy text identical
-- (drop-and-recreate is what makes this idempotent under the same filename).
DROP POLICY IF EXISTS "post_attachments_select_own_folder" ON storage.objects;
CREATE POLICY "post_attachments_select_own_folder"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'post-attachments'
  AND (storage.foldername(name))[1] = auth.uid()::text
);
