-- Read-only. Never emits statement bodies, credentials, or customer data.
-- Must not be used to replace, mark applied, revert, or execute historical SQL.
WITH migrations AS (
 SELECT version,name,statements,
  EXISTS (SELECT 1 FROM unnest(statements) s WHERE left(s,2)=chr(92)||'n') AS escaped_statement_start,
  EXISTS (SELECT 1 FROM unnest(statements) s WHERE strpos(s,chr(10))>0) AS actual_newline,
  EXISTS (SELECT 1 FROM unnest(statements) s WHERE strpos(s,chr(92)||'n')>0) AS literal_newline,
  EXISTS (
   SELECT 1 FROM unnest(statements) s
   WHERE lower(s) ~ '(net[.]http|http_post|http_get|cron[.]schedule|cron[.]alter_job|vault[.]create_secret|vault[.]update_secret|dblink|service_role_key|bearer[[:space:]]|authorization[[:space:]]*[:=]|copy[[:space:]].*program)'
  ) AS external_effect_review
 FROM supabase_migrations.schema_migrations
)
SELECT count(*) AS total_versions,
 count(*) FILTER(WHERE escaped_statement_start AND NOT actual_newline) AS definite_escaped_formatting_candidates,
 count(*) FILTER(WHERE literal_newline AND NOT escaped_statement_start) AS ambiguous_literal_newlines,
 count(*) FILTER(WHERE escaped_statement_start AND actual_newline) AS mixed_encoding_requires_manual_review,
 count(*) FILTER(WHERE external_effect_review) AS external_effect_review_versions,
 count(*) FILTER(WHERE statements IS NULL OR cardinality(statements)=0) AS absent_statement_versions,
 min(version) FILTER(WHERE escaped_statement_start) AS earliest_escaped_version,
 max(version) FILTER(WHERE escaped_statement_start) AS latest_escaped_version,
 CASE WHEN bool_or(escaped_statement_start) THEN 'blocked_history_replay'
      WHEN bool_or(statements IS NULL OR cardinality(statements)=0) THEN 'requires_history_review'
      ELSE 'formatting_preflight_clear_not_replay_proof' END AS status
FROM migrations;
