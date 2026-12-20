-- Read-only. Used against the isolated fixture; live policy expressions should
-- be screened for sensitive literals and unsupported dependencies before capture.
SELECT tablename AS table_name,policyname AS name,permissive,roles,cmd,qual,with_check
FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname;
