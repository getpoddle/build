#!/usr/bin/env bash
# Isolated test DB only. This installs the candidate and persists synthetic
# rows for the final multi-connection test; never run against customer data.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
psql -v ON_ERROR_STOP=1 -qAt <<'SQL'
BEGIN;
\i supabase/tests/enterprise_api_execution_permit_fixture.sql
SET LOCAL ROLE service_role;
SELECT public.test_runtime_issue('99200000-0000-4000-8000-000000000001',repeat('1',64));
SELECT public.test_runtime_issue('99200000-0000-4000-8000-000000000002',repeat('2',64));
RESET ROLE;
COMMIT;
SQL
# Two distinct request UUIDs, identical permit and action. One positive
# checkout is allowed; the second waits on the authorization lock and finds
# the terminal receipt, never receiving repeated permission.
for i in 1 2; do
 psql -v ON_ERROR_STOP=1 -qAt >"$tmp/consume-$i" <<SQL &
BEGIN;
SET LOCAL ROLE service_role;
SELECT public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),p.id,repeat('1',64),p.binding_digest,r.proposed_action)
 FROM public.enterprise_api_execution_permits p JOIN public.enterprise_api_action_requests r ON r.id=p.authorization_id WHERE p.permit_digest=repeat('1',64);
SELECT pg_sleep(0.3);
COMMIT;
SQL
 if [ "$i" = 1 ]; then first=$!;else second=$!;fi
done
wait "$first";wait "$second"
cat "$tmp"/consume-*
test "$(cat "$tmp"/consume-* | grep -c '"execution_allowed": true')" = 1
test "$(cat "$tmp"/consume-* | grep -c '"status": "terminal"')" = 1
# A source writer holds the exclusive revision lock. Wait until it is
# visibly executing its sleep while the mutation is uncommitted; then try
# consumption. The consumer must wait and re-read the committed revision.
psql -v ON_ERROR_STOP=1 -qAt >"$tmp/writer" <<'SQL' &
BEGIN;
UPDATE public.decision_governance_policies SET min_independent_approvers=3 WHERE organization_id='92000000-0000-4000-8000-000000000001';
SELECT pg_sleep(1.5) /* runtime_policy_writer_ready */;
COMMIT;
SQL
writer=$!
ready=0
for i in $(seq 1 40); do
 if psql -qAt -c "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND query LIKE '%runtime_policy_writer_ready%' AND wait_event='PgSleep')" | grep -qx t; then ready=1;break;fi
 sleep 0.05
done
test "$ready" = 1
psql -v ON_ERROR_STOP=1 -qAt >"$tmp/stale" <<'SQL'
BEGIN;
SET LOCAL ROLE service_role;
SELECT public.enterprise_api_consume_execution_permit(repeat('f',64),gen_random_uuid(),p.id,repeat('2',64),p.binding_digest,r.proposed_action)
 FROM public.enterprise_api_execution_permits p JOIN public.enterprise_api_action_requests r ON r.id=p.authorization_id WHERE p.permit_digest=repeat('2',64);
COMMIT;
SQL
wait "$writer"
cat "$tmp/stale"
grep -q '"status": "stale"' "$tmp/stale"
psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM public.enterprise_api_execution_permit_terminals WHERE status='consumed')<>1 THEN RAISE EXCEPTION 'Concurrent permit consumption was not single use';END IF;
END $$;
SQL
