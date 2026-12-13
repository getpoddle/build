# Enterprise API release gate
Target: PoddleUS (vzdhctpndyupgnlztsqh). Frankfurt is not a deployment target.
Do not merge or deploy until the following evidence is recorded.

- [ ] Existing frontend verification and enterprise API validation workflow pass.
- [ ] Apply full migration sequence to a disposable database; execute supabase/tests/enterprise_api_release_gate.sql.
- [ ] With two test tenants and a non-admin, verify denied admin RPCs, tenant-scoped portal and session access, revoked/expired keys, disabled products and expired contracts.
- [ ] Verify concurrent duplicate IDs, monthly quotas, minute limits, atomic rollback on session insertion failure, manual failed-session credit and late completion protection.
- [ ] Run combined War Room + Synthesis against configured test providers; verify seven agent results, synthesis schema, one quota unit and eight recorded successful call slots. Test provider failure and timeout. Validate actual model identifiers and cost records.
- [ ] Confirm destination migration parity, auth configuration, storage and required provider secrets without exposing secret values. Confirm frontend points to intended destination before release.
- [ ] Obtain explicit release approval. Apply migrations to PoddleUS only; deploy credential, combined War Room, session and retired synthesis handlers with repository JWT settings. Keep ENTERPRISE_WAR_ROOM_API_ENABLED false until smoke tests and explicit product readiness approval.
- [ ] Verify customer onboarding, portal access and controlled smoke tests before enabling product and traffic.
- [ ] Rollback: disable API environment gate and product availability; revoke affected keys if necessary; revert frontend/function release. Do not drop tables or erase audit/usage history. Database remediation requires a reviewed forward migration.

Read-only destination inspection confirmed existence and expected column types of admins, enterprise_accounts and enterprise_contracts. This is not migration parity or runtime certification. Supabase Preview was skipped on the preceding commit.
No separate synthesis entitlement or price is permitted. No other catalogue product may be marked runtime-ready without its own validated implementation.
