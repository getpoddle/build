# Frankfurt data-free relational baseline — review only

This is **not** an active migration, pg_dump replacement, or deployable production baseline.
It was reconstructed from read-only catalog structure on Frankfurt, not from PoddleUS.
It contains no customer rows, auth records, Vault values, withheld sensitive routine bodies, or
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

The original relational layer **does not contain** triggers, production grants, full Auth/Storage/platform customizations,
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
test stub, not a proof of live user-level authorization. Remaining policies and triggers still require application routines and privilege review.


## Routine catalog and isolated replay

The next layer inventories all 324 public routines and their source ACL metadata,
including 273 SECURITY DEFINER routines. 313 exact source definitions are
captured with SHA-256 and UTF-8 byte lengths; 11 bodies are withheld
(10 server-side sensitive/external criteria, one additional literal review).
The ACL inventory is descriptive only, and no production privileges are
reinstated. The server-side definition screen is conservative but is not a
complete security or secret-scanning audit.

The CI generator requires the isolated relational and first security layers,
validates the function wrapper and source fingerprints, disables function-body
checking during replay, and revokes EXECUTE from PUBLIC and synthetic client
roles. It never invokes a recovered routine. Verification compares deparsed
definitions and metadata exactly and checks that no non-owner can execute
them. This proves definition parity only, not body validity, transitive
dependencies, runtime behavior, or live authorization. The 11 withheld bodies
must be recovered through a privately reviewed process without exposing
credentials or identity values. Source ACLs, remaining policies, triggers,
managed schema, reference data and behavioral tests are separate tasks.

No remote database operations are part of the CI job. Do not copy the replay
SQL into a production migration, grant these functions access, mark historical
versions applied, or reset the primary branch based on a passing partial test.

## Function-dependent public policies

The 80 other public policies with application-routine dependencies all resolve
to nine named routines in the screened recovery set. None requires a withheld
routine directly. The third security layer replays those policies after the
routine layer, checks the complete 305-policy catalog and resolved direct
dependencies, and repeats both client-grant checks. The remaining one of 306
public policies is intentionally withheld; fourteen Storage policies remain
outside the fixture. The catalog query also found 112 non-internal public
triggers (including two constraint triggers), of which four directly depend on
withheld routines, two auth triggers, and eleven managed Storage triggers.
No triggers were enabled or fired. Runtime and transitive authorization
dependencies remain to be tested.

### Unified decision response release rehearsal

The same disposable pipeline now applies the exact merged linked War Room and
canonical registration migrations, followed by the reviewed linked Quick
Analysis and unified reader candidates, in a transaction which is rolled back.
This checks migration/catalog compatibility against the captured Frankfurt
relational layer, not a simplified feature fixture. It checks all ten missing
core RPC signatures, server-only execution grants, organization-owned decision
constraints, the linked War Room completion trigger, RLS on new tables and
rejection of malformed requests. The existing captured queue and governance
reader are prerequisite catalog objects; this is not a replay of their history.

This is not a production release: earlier held routines, managed schemas,
existing triggers, grants, reference data and populated-row compatibility are
not reconstructed by this test. Optional execution-outcome integration and
end-to-end worker/model responses remain outside this rehearsal. Do not apply
the review SQL or enable runtime feature flags on Frankfurt based solely on a
green rehearsal. Verify real triggers, service-role ACLs, data constraints,
policy and quota behavior, separately reviewed candidate dependencies,
scheduler operation and an authorized sandbox request with a completed AI
response first. No hosted database changes or migration history repairs occur
in this workflow.

### Public trigger recovery

The Frankfurt catalog contains 112 application-table triggers (two deferred
constraint triggers), all enabled normally. The trigger manifest recovers 108
exact definitions, including the three commercial audit triggers whose single
arguments were independently verified as non-secret entity labels. Four
triggers remain held because their routine definitions are withheld: two
protected-administrator guards and two email notification triggers. Two Auth
and eleven Storage triggers need separate platform-aware review.
The isolated CI verifies exact deparsed trigger definitions, routine parity
and denial of non-owner function execution, then reruns the unified API DDL
rehearsal with these triggers present. No trigger is fired or runtime
behavior claimed, no client grants restored, and no hosted history modified.
The withheld administrator safeguards are mandatory before any baseline can
be adopted; never treat the partial trigger set as deployable.

### Additional screened definitions and managed-schema inventory

Two recovered public routines now match their exact original hashes:
`record_outcome_measurement_with_upload` (passed the standard screen) and
`get_supabase_url` (reviewed, pinned public Frankfurt endpoint; no
credential and no network call). There are now 315 of 324 routines, with
nine still held. The literal-false password-reset denial policy is recovered,
so all 306 public policies match. The exact public-domain citation regex
check is restored, bringing ordinary public constraints to 658; the two
deferred constraint triggers are separately restored by trigger replay.

The managed-layer fixture captures all 14 Storage access policies, five
application bucket configurations (only avatars is public), and both custom
Auth triggers. It verifies definitions in a minimal synthetic schema, not a
full Supabase managed-platform instance. Eleven Supabase-owned Storage
triggers are inventoried only; the Storage service must install its own
internals. No Auth users, Storage objects, credentials, customer records,
production grants or managed platform internals are copied. The fixture
does not exercise Auth registration, email, Storage uploads or actual
tenant access. A full production migration still requires the private
review of nine withheld routines (including administrator and email
safeguards), complete role/ACL and reference-data review, safe private
history backup, full platform replay, and verified branch creation.

### Populated commercial authorization rehearsal

After the existing schema, policy, trigger and ACL parity checks, the isolated transaction creates two synthetic organizations through the recovered signup and commercial audit triggers, explicitly models only the service role's required grants/RLS bypass, and verifies organization-owned decision registration, provenance and lifecycle, duplicate/capacity denial without quota consumption, cross-tenant unified response denial, and licence suspension. The synthetic rows and role changes are rolled back; the test does not send emails or invoke models, import customer data, or validate the complete managed platform or historic production grants. This remains a release rehearsal, not authorization to change production history.
