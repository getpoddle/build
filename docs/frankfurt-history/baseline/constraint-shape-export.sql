-- Read-only. Used against the disposable fixture, not to expose live expressions.
SELECT c.relname AS table_name,k.conname AS name,k.contype::text AS type,pg_get_constraintdef(k.oid,false) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' AND k.contype IN ('p','u','c','f')
ORDER BY c.relname,k.conname;
