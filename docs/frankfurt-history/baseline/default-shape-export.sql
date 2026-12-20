-- Read-only. Review default expressions before use; they may contain sensitive
-- literals. The captured manifest contains only the reviewed benign defaults.
SELECT c.relname AS table_name,a.attname AS column_name,pg_get_expr(d.adbin,d.adrelid) AS definition
FROM pg_attrdef d JOIN pg_class c ON c.oid=d.adrelid JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=d.adnum
WHERE n.nspname='public' AND c.relkind='r'
ORDER BY c.relname,a.attnum;
