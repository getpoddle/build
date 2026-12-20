-- P0 Phase 10a review candidate; isolated CI only. Apply after evidence reviews
-- and before policy binding. No production migration or execution permission.
BEGIN;
CREATE TABLE public.enterprise_api_input_revisions (
 scope text NOT NULL CHECK(scope IN ('decision','organization','account','product','authorization','maintenance')),
 scope_id text NOT NULL CHECK(length(scope_id) BETWEEN 1 AND 100),
 revision bigint NOT NULL CHECK(revision > 0),
 PRIMARY KEY(scope,scope_id)
);
ALTER TABLE public.enterprise_api_input_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.enterprise_api_input_revisions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.enterprise_api_input_revisions TO service_role;

-- Only installed triggers may advance counters. The scope field comes from
-- the fixed trigger arguments, never a caller-provided RPC or JWT. Both old and
-- new scopes advance on reassignment; UPDATE with identical row data is a no-op.
-- Transactional upserts serialize concurrent increments and roll back together
-- with the source write. No sequence allocation/commit ordering race.
CREATE FUNCTION public.enterprise_api_advance_input_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE old_row jsonb; new_row jsonb; v_scope text; v_id text;
BEGIN
 IF TG_OP='TRUNCATE' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('maintenance:all',913761));
  INSERT INTO public.enterprise_api_input_revisions AS revisions(scope,scope_id,revision)
  VALUES('maintenance','all',1)
  ON CONFLICT(scope,scope_id) DO UPDATE SET revision=revisions.revision+1;
  RETURN NULL;
 END IF;
 IF TG_OP IN ('UPDATE','DELETE') THEN old_row:=to_jsonb(OLD); END IF;
 IF TG_OP IN ('UPDATE','INSERT') THEN new_row:=to_jsonb(NEW); END IF;
 IF old_row IS NOT DISTINCT FROM new_row THEN RETURN NULL; END IF;
 v_scope:=TG_ARGV[0];
 FOR v_id IN SELECT DISTINCT k FROM unnest(ARRAY[old_row->>TG_ARGV[1],new_row->>TG_ARGV[1]]) t(k) WHERE k IS NOT NULL ORDER BY k LOOP
  -- Runtime permit operations take the corresponding shared transaction locks.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_scope||':'||v_id,913761));
  INSERT INTO public.enterprise_api_input_revisions AS revisions(scope,scope_id,revision)
  VALUES(v_scope,v_id,1)
  ON CONFLICT(scope,scope_id) DO UPDATE SET revision=revisions.revision+1;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_advance_input_revision() FROM PUBLIC,anon,authenticated,service_role;

-- Keep database schema dependencies explicit. An unexpected column/table
-- mismatch aborts installation, rather than silently dropping invalidation.
-- Decision events, human review receipts and usage counters are intentionally
-- excluded: recording a review or reserving quota must not stale its binding.
DO $$
DECLARE t record;
BEGIN
 FOR t IN SELECT * FROM (VALUES
  ('workspaces','decision','id'),
  ('decision_financial_commitments','decision','workspace_id'),
  ('decision_evidence_files','decision','workspace_id'),
  ('decision_claim_evidence','decision','workspace_id'),
  ('domain_owners','decision','workspace_id'),
  ('decision_outcome_plans','decision','workspace_id'),
  ('decision_outcome_metrics','decision','workspace_id'),
  ('decision_versions','decision','workspace_id'),
  ('decision_lifecycles','decision','workspace_id'),
  ('workspace_synthesis','decision','workspace_id'),
  ('decision_claims','decision','workspace_id'),
  ('enterprise_api_evidence_reviews','decision','decision_id'),
  ('decision_governance_policies','organization','organization_id'),
  ('organization_members','organization','organization_id'),
  ('enterprise_accounts','account','id'),
  ('enterprise_contracts','account','account_id'),
  ('enterprise_licences','account','account_id'),
  ('enterprise_api_entitlements','account','account_id'),
  ('enterprise_api_keys','account','account_id'),
  ('enterprise_api_key_scopes','account','account_id'),
  ('enterprise_api_agent_grants','account','account_id'),
  ('enterprise_api_evidence_reviewers','account','account_id'),
  ('enterprise_api_products','product','code'),
  ('enterprise_api_action_requests','authorization','id')
 ) v(table_name,scope_name,scope_column) ORDER BY table_name LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute
   WHERE attrelid=to_regclass(format('public.%I',t.table_name)) AND attname=t.scope_column AND attnum>0 AND NOT attisdropped) THEN
   RAISE EXCEPTION 'Missing revision source %.%',t.table_name,t.scope_column;
  END IF;
  EXECUTE format('CREATE TRIGGER enterprise_api_input_revision_row AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_advance_input_revision(%L,%L)',t.table_name,t.scope_name,t.scope_column);
  EXECUTE format('CREATE TRIGGER enterprise_api_input_revision_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.enterprise_api_advance_input_revision()',t.table_name);
 END LOOP;
END $$;

-- Read all counters from the SAME MVCC snapshot as policy inputs. A missing
-- scope has never been changed since installation (revision zero). An existing
-- pre-revision binding lacks this object, so it cannot match a new snapshot.
-- Deliberately conservative: any credential/entitlement changes in the
-- account, or membership/policy changes in the organization, require review.
CREATE FUNCTION public.enterprise_api_input_revision_snapshot(p_decision uuid,p_organization uuid,p_account uuid,p_authorization uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT jsonb_object_agg(v.scope||':'||v.scope_id,coalesce(r.revision,0))
 FROM (VALUES
  ('decision',p_decision::text),('organization',p_organization::text),('account',p_account::text),('authorization',p_authorization::text),
  ('product','decision_ledger'),('product','decision_assurance'),('product','delegation_of_authority'),('product','evidence_verification'),
  ('maintenance','all')
 ) v(scope,scope_id)
 LEFT JOIN public.enterprise_api_input_revisions r ON r.scope=v.scope AND r.scope_id=v.scope_id
 WHERE current_user='service_role' AND p_decision IS NOT NULL AND p_organization IS NOT NULL AND p_account IS NOT NULL AND p_authorization IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_input_revision_snapshot(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_input_revision_snapshot(uuid,uuid,uuid,uuid) TO service_role;
COMMIT;
