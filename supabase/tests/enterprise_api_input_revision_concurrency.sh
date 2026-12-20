#!/usr/bin/env bash
# Isolated test DB only. Two concurrent transactions change different rows in
# the same organizational scope. Their committed increments must not be lost.
set -euo pipefail
psql -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO public.organization_members(organization_id,user_id) VALUES
 ('98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000002'),
 ('98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000003');
DO $$ BEGIN
 IF (SELECT revision FROM public.enterprise_api_input_revisions
     WHERE scope='organization' AND scope_id='98000000-0000-4000-8000-000000000001') IS DISTINCT FROM 2::bigint THEN
  RAISE EXCEPTION 'Revision baseline incorrect';
 END IF;
END $$;
SQL
psql -v ON_ERROR_STOP=1 <<'SQL' &
BEGIN;
UPDATE public.organization_members SET user_id='98000000-0000-4000-8000-000000000004'
 WHERE user_id='98000000-0000-4000-8000-000000000002';
SELECT pg_sleep(0.5);
COMMIT;
SQL
first=$!
psql -v ON_ERROR_STOP=1 <<'SQL' &
BEGIN;
UPDATE public.organization_members SET user_id='98000000-0000-4000-8000-000000000005'
 WHERE user_id='98000000-0000-4000-8000-000000000003';
COMMIT;
SQL
second=$!
wait "$first"
wait "$second"
psql -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE public.organization_members SET user_id='98000000-0000-4000-8000-000000000006'
 WHERE user_id='98000000-0000-4000-8000-000000000004';
ROLLBACK;
-- Restore the first committed row in a third transaction. The original
-- content may match again, but its revision can only advance, not rewind.
UPDATE public.organization_members SET user_id='98000000-0000-4000-8000-000000000002'
 WHERE user_id='98000000-0000-4000-8000-000000000004';
DO $$ BEGIN
 IF (SELECT revision FROM public.enterprise_api_input_revisions
     WHERE scope='organization' AND scope_id='98000000-0000-4000-8000-000000000001') IS DISTINCT FROM 5::bigint THEN
  RAISE EXCEPTION 'Concurrent commit, rollback or restoration lost a revision';
 END IF;
END $$;
-- Reassign membership: both old and new organizational revision scopes count.
UPDATE public.organization_members SET organization_id='98000000-0000-4000-8000-000000000007'
 WHERE user_id='98000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 IF (SELECT revision FROM public.enterprise_api_input_revisions WHERE scope='organization' AND scope_id='98000000-0000-4000-8000-000000000001') IS DISTINCT FROM 6::bigint
 OR (SELECT revision FROM public.enterprise_api_input_revisions WHERE scope='organization' AND scope_id='98000000-0000-4000-8000-000000000007') IS DISTINCT FROM 1::bigint THEN
  RAISE EXCEPTION 'Scope reassignment failed to invalidate both organizations';
 END IF;
END $$;
SQL
