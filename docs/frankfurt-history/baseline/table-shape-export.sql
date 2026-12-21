-- Read-only catalog query. Exports ONLY structural identifiers/types/nullability,
-- identity sequence configuration and RLS flags. No column defaults, rows,
-- comments, function bodies, policy expressions, grants, or credentials.
-- Each page must use the same source snapshot. This is a review-only structural
-- foundation, not a production migration or complete schema dump.
WITH table_shapes AS (
 SELECT c.relname AS name,
  jsonb_agg(jsonb_build_object(
   'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
   'not_null',a.attnotnull,'identity',a.attidentity::text,
   'sequence',CASE WHEN a.attidentity<>'' THEN
    jsonb_build_object('name',s.relname,'start',seq.seqstart::text,'increment',seq.seqincrement::text,
      'min',seq.seqmin::text,'max',seq.seqmax::text,'cache',seq.seqcache::text,'cycle',seq.seqcycle)
   END
  ) ORDER BY a.attnum) AS columns,
  c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
  c.relpersistence::text AS persistence,
  count(*) FILTER(WHERE a.attgenerated<>'') AS generated_columns
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 LEFT JOIN pg_class s ON s.oid=to_regclass(pg_get_serial_sequence(format('%I.%I',n.nspname,c.relname),a.attname))
 LEFT JOIN pg_sequence seq ON seq.seqrelid=s.oid
 WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relispartition
 GROUP BY c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relpersistence
)
SELECT name,columns,rls,force_rls,persistence,generated_columns FROM table_shapes ORDER BY name;
