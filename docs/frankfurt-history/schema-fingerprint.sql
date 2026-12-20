-- Read-only schema equivalence evidence. Does not read application, Auth, Vault,
-- storage or migration data; function bodies and policy expressions stay in
-- PostgreSQL. Only grouped counts and SHA-256 digests leave the database.
-- Compare using the same PostgreSQL/Supabase versions and session search path.
WITH relevant_relations AS (
 SELECT c.*,n.nspname AS schema_name
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')
), objects(kind,identity,definition) AS (
 SELECT 'relations',schema_name||'.'||relname,
 jsonb_build_array(relkind,relrowsecurity,relforcerowsecurity,relpersistence,pg_get_userbyid(relowner),relacl::text,reloptions,CASE WHEN relkind IN ('v','m') THEN pg_get_viewdef(oid,false) END)::text
 FROM relevant_relations
 UNION ALL
 SELECT 'columns',r.schema_name||'.'||r.relname||'.'||a.attname,
 jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid),a.attacl::text)::text
 FROM relevant_relations r JOIN pg_attribute a ON a.attrelid=r.oid
 LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped
 UNION ALL
 SELECT 'constraints',r.schema_name||'.'||r.relname||'.'||c.conname,
 jsonb_build_array(pg_get_constraintdef(c.oid,false),c.convalidated,c.condeferrable,c.condeferred)::text
 FROM relevant_relations r JOIN pg_constraint c ON c.conrelid=r.oid
 UNION ALL
 SELECT 'indexes',r.schema_name||'.'||r.relname||'.'||ic.relname,
 jsonb_build_array(pg_get_indexdef(i.indexrelid,0,false),i.indisvalid,i.indisready,i.indisunique,i.indisprimary)::text
 FROM relevant_relations r JOIN pg_index i ON i.indrelid=r.oid JOIN pg_class ic ON ic.oid=i.indexrelid
 UNION ALL
 SELECT 'functions',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
 jsonb_build_array(pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),p.proacl::text)::text
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p','w')
 UNION ALL
 SELECT 'policies',p.schemaname||'.'||p.tablename||'.'||p.policyname,
 jsonb_build_array(p.permissive,p.roles,p.cmd,p.qual,p.with_check)::text
 FROM pg_policies p WHERE p.schemaname IN ('public','auth','storage')
 UNION ALL
 SELECT 'triggers',n.nspname||'.'||c.relname||'.'||t.tgname,
 jsonb_build_array(pg_get_triggerdef(t.oid,false),t.tgenabled)::text
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
 WHERE NOT t.tgisinternal AND (n.nspname='public' OR (n.nspname IN ('auth','storage') AND pn.nspname='public'))
 UNION ALL
 SELECT 'enums',n.nspname||'.'||t.typname,
 jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)::text
 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace
 WHERE n.nspname='public' GROUP BY n.nspname,t.typname
 UNION ALL
 SELECT 'extensions',e.extname,jsonb_build_array(e.extversion,n.nspname)::text
 FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 UNION ALL
 SELECT 'schema_grants',nspname,jsonb_build_array(pg_get_userbyid(nspowner),nspacl::text)::text
 FROM pg_namespace WHERE nspname IN ('public','auth','storage')
)
SELECT kind,count(*) AS objects,
 encode(extensions.digest(string_agg(jsonb_build_array(identity,definition)::text,chr(10) ORDER BY identity,definition),'sha256'),'hex') AS fingerprint
FROM objects GROUP BY kind ORDER BY kind;
