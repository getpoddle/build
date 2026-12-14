# Frankfurt Package C migration record

Applied migration: `20261214131346_enterprise_api_package_c`.

Source: `docs/enterprise-api-package-c.review.sql` at merge commit `3cc4f4545e2d8600d476675353119d1ca17eb773`.

Frankfurt project: `bggdthmhcanzzuqkztdo`. Applied successfully before merge; do not replay this SQL on Frankfurt. Both RPCs are SECURITY INVOKER, service-role only. All products remained disabled at installation. Twelve Package C edge functions deployed from the merge commit.

This record maps the remote migration to its reviewed source. It does not repair earlier migration version mismatches or establish a fully reproducible CLI migration chain. Do not run db push or migration repair until those mismatches are reconciled.
