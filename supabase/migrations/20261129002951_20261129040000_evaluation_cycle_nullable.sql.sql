/*
# Allow standalone policy evaluations without an approval cycle

1. Purpose
The deterministic evaluator `evaluate_decision_governance_policies` can be
called with no approval cycle (for example, the Governance tab on a decision
record reads current requirements read-only, before any submission). The
`decision_policy_evaluations.approval_cycle` column was created NOT NULL, so
every such evaluation failed. Cycle-bound enforcement (submission and
authorization hooks) always passes a cycle and is unaffected.

2. Changed tables
- `decision_policy_evaluations`: `approval_cycle` is now nullable.
  NULL means the evaluation was a standalone/read-only evaluation not bound
  to an approval cycle.

3. Security
- No change to RLS, grants, or policies.
*/

ALTER TABLE public.decision_policy_evaluations ALTER COLUMN approval_cycle DROP NOT NULL;