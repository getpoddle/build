SELECT pg_get_functiondef(oid) FROM pg_proc
WHERE pronamespace='public'::regnamespace
AND proname='evaluate_decision_governance_policies'
AND oid::regprocedure::text LIKE 'evaluate_decision_governance_policies(uuid, integer)';