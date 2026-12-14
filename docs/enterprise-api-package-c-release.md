# Package C release gate

All endpoints remain disabled until isolated tests and Frankfurt smoke tests pass. Do not deploy to US.

## Contract
GET /functions/v1/enterprise-api-{endpoint}?decision_id=<uuid>&offset=0&limit=100
Authorization: Bearer pdl_live_<64 lowercase hex characters>

- decision-ledger: scope `decision_ledger`
- decision-map: scope `decision_map`
- decision-ownership: scope `decision_ownership`
- decision-assurance: scope `decision_assurance`
- decision-exposure: scope `decision_exposure`
- delegation-of-authority: scope `delegation_of_authority`
- evidence-identification: scope `evidence_identification`
- evidence-verification: scope `evidence_verification`
- outcome-intelligence: scope `outcome_intelligence`
- governance-reporting: scope `governance_report`
- pattern-intelligence: scope `pattern_intelligence`

POST /functions/v1/enterprise-api-quick-analysis requires the same authorization plus Idempotency-Key (UUID) and JSON {"question":"...","context":"..."}. Analysis is advisory. Duplicate requests return 409; no replay cache is provided. Retrieval returns 404 for unavailable or unauthorized decisions, 429 for quotas, 503 for disabled or unavailable runtime. Pagination is per collection. Each endpoint has a separate ENTERPRISE_<PRODUCT>_API_ENABLED flag (governance reporting uses GOVERNANCE_REPORT).

## Release blockers
- Validate SQL against isolated production-shaped fixture, including tenant isolation, encrypted records, suspended licences, scope mismatch, rate and quota limits, provider usage constraints and duplicate requests.
- Pattern Intelligence currently exposes organization category counts only; no personal profiles or inferred bias scores.
- Governance Reporting currently returns structured governance records, not full generated reports.
- Review Quick Analysis provider failure accounting and licence race conditions.
- Confirm canonical catalogue and admin UI mapping, then install reviewed SQL as tracked migration. Deploy with flags off and enable only approved test accounts. No customer activation without verification.
