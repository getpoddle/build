# US-to-Frankfurt parity audit

Frankfurt remains production. No US routing changes.

507 Frankfurt migration versions are present in US; 20 additional US versions exist. Frankfurt has 137 public base tables; US has 138, including auth_email_rate_limits.

Four US RPC restriction migrations cover 21 functions. Frankfurt already denies anon and authenticated execution for all 21. Service role can execute 17; exceptions: _enterprise_entitlement_core, cleanup_expired_deletions, delete_user_account, pg_authid_delete_user. Do not grant these without call-site and privilege review.

Frankfurt has duplicate nonunique btree indexes idx_pdf_exports_user and idx_pdf_exports_user_id on public.pdf_exports(user_id). Candidate removal requires dependency and validity check. US URL fallback migration excluded. Remaining policies, functions, indexes and auth email rate limiter require semantic parity and integration testing.
