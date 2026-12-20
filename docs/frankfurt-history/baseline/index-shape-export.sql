-- Read-only. Standalone indexes; PK/unique constraint indexes are implicit.
SELECT c.relname AS table_name,ic.relname AS name,pg_get_indexdef(i.indexrelid,0,false) AS definition,i.indisunique AS unique
FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_class ic ON ic.oid=i.indexrelid
WHERE n.nspname='public' AND c.relkind='r'
AND NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conindid=i.indexrelid AND k.contype IN ('p','u','x'))
ORDER BY c.relname,ic.relname;
