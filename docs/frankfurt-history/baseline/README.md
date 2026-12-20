# Frankfurt data-free relational baseline — review only

This is **not** an active migration, pg_dump replacement, or deployable production baseline.
It was reconstructed from read-only catalog structure on Frankfurt, not from PoddleUS.
It contains no customer rows, auth records, Vault values, application function bodies, or
historical DML. No production migration history was modified.

The captured manifest contains 159 ordinary public application tables with 1,411 columns,
all with RLS enabled, two enums, three identity sequences (sequence settings stored as
decimal strings to prevent 64-bit precision loss), 568 reviewed defaults, 159 primary
keys, 71 unique constraints, 234 foreign keys, 193 checks, and 230 standalone indexes.
PK/unique constraint indexes are created by PostgreSQL, for 460 indexes in total.

Three constraint definitions are deliberately not included: two constraint triggers
that depend on application functions and the URL-containing check listed in held.json.
The index on password-reset attempt metadata is schema DDL only, not a row export.
The current production fingerprint matched the previous ten-category snapshot after extraction.

Use the dedicated `Frankfurt relational baseline validation` workflow to build the
candidate in a clean PostgreSQL 17 service named `frankfurt_baseline_test`. The generator
refuses a nonempty or differently named database and only accepts reviewed structural
types, expressions and identifiers. The fixture supplies a synthetic empty auth.users
table and auth.uid() stub for relational dependencies. No remote credentials are used.
The comparison checks the table/type/default/constraint/index catalog against captured
structures and all application tables must remain empty.

This layer **does not contain** the public application routines, views, RLS policy
definitions, triggers, production grants, full Auth/Storage/platform customizations,
required non-secret reference data, extension/configuration parity, schema changes
after the capture, or enterprise PR #30 migrations. Those must be separately recovered
and tested against the complete independent schema fingerprint; do not activate or
mark this layer as applied in Frankfurt. Keeping RLS enabled without policies in the
disposable fixture is deliberate fail-closed behavior, not a usable app.

No branch status has been changed. Continue with the remaining schema layers, a
complete validated baseline and a backup/approved migration-history repair before
retrying the default branch. Never reset Frankfurt production or replay old DML,
credential or external-network migrations blindly.

## First security layer

The follow-up captures and replays 225 public policies whose catalog dependency
analysis found no public application function dependency and whose expressions passed
the sensitive-literal screen. Public source inventory: 306 policies, 80 depend on
public functions and one additional policy was held by the screen. Fourteen
Storage policies remain for the managed-platform layer. Both public Stripe views
were recovered with their existing `security_invoker=true` setting. CI validates
the policy/view catalog, and the synthetic client roles remain unprivileged;
existing production grants are intentionally not recreated. Auth.uid() is only a
test stub, not a proof of live user-level authorization. All 324 application
routines, including 273 SECURITY DEFINER routines, still require recovery and
privilege review, and remaining policies and triggers require actual routines.
