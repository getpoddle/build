# Approved API subscription pricing (USD/month)
| Plan | Price | Shared governance operations | Quick Analysis | War Room |
|---|---:|---:|---:|---:|
| Developer | $99 | 1,000 | 25 | 5 |
| Business | $499 | 10,000 | 250 | 50 |
| Enterprise | $1,500 | 50,000 | 1,000 | 250 |
Custom Enterprise remains sales-led (support@poddleme.com).

Fixed recurring pricing; no automatic overage, extra spend or payment initiation by this change. Allowances reset on UTC calendar months (not Stripe invoice dates); the existing API reserves on admission, not successful completion. A failed accepted job can consume a unit; read routes already metered by the existing gateway remain metered. Refunds/credits, unmetered result reads, invoice-period accounting, disputes and buy-more/overage need a separate reconciliation design. Governance reports available in Business and Enterprise; 15 public product codes supported, all other entitlements negotiated. Rate limits selected for launch: 30/60/120 per product per minute. Workspace cap follows governance request allowance; AI session cap is quick+war.

Release: install the console, billing and standard plans review SQL in order after Frankfurt-compatible rehearsals, backup, unified API schema/workers and migration history remediation. Compare the reservation routine with current Frankfurt first; ensure gateway routes all usage through it and verify end-to-end concurrent quota limits. No production changes in this PR. Register three recurring USD Stripe Price IDs ($99, $499, $1500; interval=month, quantity=1) in the correct Stripe mode. Invoke service-only `enterprise_api_configure_standard_plans` with those three real IDs; never insert placeholder IDs. It creates disabled catalogue entries atomically. Verify actual Stripe price objects and customer flows, enable plan rows only after verification, then enable flags. Do not mix test and live catalogue data. Never modify a sold plan's configuration. No PoddleUS changes.
