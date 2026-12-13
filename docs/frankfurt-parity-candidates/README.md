# Quarantined SQL candidates — do not deploy

Workspace migration grants authenticated access to two RPCs currently restricted in Frankfurt; review callers and authorization before promotion. Organization migration counts the invite being accepted toward the seat limit, potentially rejecting acceptance at full reserved capacity; test and correct before promotion. Metering/Teams migration revokes direct grants; five enterprise tables currently have broad grants in Frankfurt, but RLS and frontend/admin dependencies need review. These files are intentionally outside supabase/migrations.
