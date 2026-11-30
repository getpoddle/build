/*
# Deny direct client downloads of confidential evidence (Phase 1.1 lockdown)

1. Plain-English summary
   Phase 1.1 moved all confidential downloads and previews through the
   file-access-gateway Edge Function, which verifies authentication, workspace
   membership, canonical paths and resource registration before serving bytes.
   Until this migration is applied, a signed-in user could still fetch objects
   DIRECTLY from the two confidential Storage buckets using the storage API,
   because the Phase 1 SELECT policies only require workspace membership (and
   the uploader folder rule). That bypasses the gateway's authorization chain
   and its authoritative audit records.

   This migration removes the direct-read policies on the two confidential
   buckets so that ONLY backend code (service_role, e.g. the gateway) can read
   those objects. Upload paths are NOT changed: the Phase 1 INSERT policies
   remain in force, so direct uploads continue to work exactly as before.

2. Affected objects
   - storage.objects SELECT policies on bucket `decision-evidence`:
     `npi_evidence_storage_read` (dropped).
   - storage.objects SELECT policies on bucket `decision-outcome-evidence`:
     `outcome_evidence_storage_read` (dropped).

3. Security
   - After this migration, an authenticated user calling
     `supabase.storage.from('decision-evidence').download(path)` receives
     "Permission denied" instead of file bytes. The same applies to
     `decision-outcome-evidence`.
   - Reads by the gateway (service_role) are unaffected: service_role bypasses
     RLS and still needs its existing storage access.
   - No INSERT, UPDATE or DELETE policy is modified. No data is changed.

4. Preconditions (verify before applying)
   - The file-access-gateway Edge Function is deployed and verified.
   - The published frontend routes all confidential downloads/previews through
     the gateway (DecisionEvidenceAttachments + DecisionOutcomeMeasurements).
   - Rollback: recreate the two dropped SELECT policies from the Phase 1
     migration `20261129120000_storage_private_buckets.sql` (statements
     preserved there).
*/
