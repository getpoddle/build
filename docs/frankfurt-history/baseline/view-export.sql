-- Read-only; no view rows are evaluated or exported.
SELECT c.relname AS name,c.reloptions AS options,pg_get_viewdef(c.oid,false) AS definition
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='v' ORDER BY c.relname;
