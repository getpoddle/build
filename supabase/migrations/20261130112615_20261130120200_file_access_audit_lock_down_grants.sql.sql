/*
# File-access audit: hard-denial grants

1. Summary
Supabase default privileges grant ALL on new public tables to anon/authenticated.
Row level security on file_access_audit already prevented any actual row from
being modified or deleted (no UPDATE/DELETE policies exist), but this migration
removes the table privileges entirely so mutation attempts fail with an explicit
permission error rather than a silent zero-row no-op. Defense in depth for the
append-only guarantee.

2. Security changes
- REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on
  public.file_access_audit FROM anon AND authenticated.
- SELECT is retained for authenticated: the only SELECT policy scopes rows to
  the caller's own events and their workspace events (unchanged).
- Writes remain possible only through public.log_file_access (SECURITY DEFINER,
  actor derived from auth.uid()).

3. Rollback
GRANT ALL ON public.file_access_audit TO anon, authenticated;
(RLS still prevents unauthorized row access; rollback is not recommended.)

4. Important notes
1. service_role access is unchanged.
2. Idempotent: revocations can be re-run harmlessly.
*/

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.file_access_audit FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.file_access_audit FROM authenticated;
