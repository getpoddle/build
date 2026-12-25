# Historical recovery release gate

Run from a private workstation with psql and a read-only Frankfurt connection configured via libpq. Never put credentials in the repository.

1. Export into a private directory outside the checkout: python3 scripts/recover-historical-migrations.py --output /private/recovery
2. Compare manifest versions against the source registry and current main migration files. Resolve all missing, duplicate and conflicting versions.
3. Review every statement for credentials, personal data, external network calls, environment references and destructive operations. The regex is only preliminary screening. Held SQL must be recovered privately for manual review; never publish raw secrets. Record any necessary transformations separately with original and replacement hashes. Do not mark modified SQL as original.
4. Approve only reviewed files in the manifest. Do not commit the private export wholesale.
5. Provision a disposable local Supabase stack without production credentials or network egress. Ensure the public schema is empty. Run python3 scripts/validate-historical-replay.py /private/recovery.
6. Compare resulting schema, policies, grants and triggers with the intended baseline; run application regression tests and review repository-only migrations separately.
7. Promote only approved SQL after successful validation. Never repair production history or run db push based on this inventory alone.

Current status: tooling implemented; full extraction, manual screening, isolated replay and regression results not yet recorded. This PR is not deployment authorization.
