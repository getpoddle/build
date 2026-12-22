# Frankfurt historical migration reconciliation checkpoint (2026-12-20)

This directory is **not** a migration directory. Never execute these historical candidates on the live Poddle database. Frankfurt remains primary; no changes to PoddleUS.

## Verified inventory

A read-only PostgreSQL query reconstructed the stored statement arrays with semicolon separators and calculated Git blob hashes over the UTF-8 bytes, both as stored and after replacing literal newline escapes. Compared against the recursive Git tree pinned at `da2f314e2d09b958a8372edce32ae10959ead260` (current main at audit time), the result is:

- 427 versions match a canonical source byte-for-byte only after the newline decoding.
- 34 versions match a canonical source without decoding, including six found under docs rather than the migration directories.
- Of these 461 matches, 433 have the same timestamp and 28 match a source with a different timestamp or a non-versioned documentation path. Do not apply those files twice or rename version history blindly.
- 88 versions have no exact matching source found, including the first historical version. Additional historical branches were searched without further exact matches. One more historical version has a whitespace-normalized near match, held unresolved because it is not byte-identical under the approved transformation.
- The separate redacted Frankfurt inventory reports 476 apparently escaped statement-start versions and 34 versions requiring external-effect or credential review. The counts measure different properties and need not equal the matched counts.

The shards `manifest-*.tsv` contain version, migration name, Git blob hashes, classification and canonical path/ref, not raw history or customer data. A second read-only query on Frankfurt using the complete manifest returned 427 canonical encoding matches, 34 canonical exact matches, 88 unresolved sources and **no drift**.

Three missing early sources were reconstructed from their stored statement arrays into review-only SQL files, and their hashes agree with the database-generated decoded hashes. They are **not independently sourced originals**. They contain legacy schemas and RLS and must never be treated as a modern security baseline. The dedicated workflow checks the pinned byte matches and replays the historical first twelve migrations only in a disposable PostgreSQL fixture (synthetic Auth/Storage), not Frankfurt. Even a passing prefix run is not proof of the remaining 537 versions or full production schema equivalence.

## Running the read-only check again

From a repository checkout:

```sh
python3 scripts/frankfurt-history-audit.py --verify-git
python3 scripts/frankfurt-history-audit.py --sql > /private/frankfurt-audit.sql
```

The second command only prints SQL. Run it against Frankfurt through an authorized read-only connection or the Supabase SQL editor. It never writes history. The comparison identifies missing/unexpected versions and changes to either hash, so stale manifests fail reconciliation. Fetch each pinned Git commit before the first command in shallow checkouts.

## Release decision

Default branch is still MIGRATIONS_FAILED, while the Frankfurt production project is ACTIVE_HEALTHY. Do not reset the default branch, deploy PR #30 schema, or delete or mark historical versions as applied. The remaining 88 versions must be independently sourced or recovered privately with review of all transformations; alternatively obtain a vetted schema-only baseline (including custom Auth/Storage/RLS/roles/extensions and application-required non-secret reference data). Review historical side effects, secrets, and SQL literals; replay only in a disposable network-isolated environment without production credentials and compare the final catalog. A source match is **not** permission to rerun an old migration. No live secrets, application records, or migration history were changed.

Only after a validated complete replay or equivalent reviewed baseline and recoverable private backup of the existing history should an authorized operator reconcile the production tracking metadata and retry the failed branch workflow. Verify the actual status and confirm a disposable data-free Frankfurt preview provisions correctly; then proceed to PR #30 production-shaped testing.

## Schema parity evidence

The read-only query `schema-fingerprint.sql` collects grouped counts and SHA-256 fingerprints of catalog definitions without exporting function text, rows or credentials. `schema-fingerprint.json` is the December 20 Frankfurt reference (164 public relations, 1,439 columns, 660 constraints, 324 routines, 320 policies, 114 triggers, plus indexes, enums, extensions and schema grants). Use it to compare an independently restored schema-only baseline with the same platform version and search path. It is an additional drift gate, not a substitute for a complete schema dump/diff, roles and managed-schema customizations, application reference rows, scheduler/Vault configuration review, or app integration tests. A mismatch requires investigation; never edit a schema simply to force a hash match.

## Organization-invite migration recovery (PR #24)

The original `20261216173155` SQL is retained as a review-only source in this directory. Removing the single trailing newline from PR #24's file reproduces the captured Frankfurt statement-array blob `c66c2f21af6b23324fef7672ddc9fb80237c2eff` exactly. The later active migration `20261216174605_repair_enterprise_org_invitation_acceptance.sql` already contains the equivalent notification constraint change and the hardened acceptance flow. Do not replay the older constraint replacement on a populated database, add it as a new active migration, or change history markers on the strength of this source alone. The manifest's prior unresolved classification remains pending independent source reconciliation.

## December 22 inventory refresh

The December 20 snapshot above is retained as historical evidence. A new read-only comparison found one subsequent migration, `20261221202613_enterprise_api_access_summary_independent_release`. Its stored and decoded Git blob hashes both exactly match the versioned SQL pinned at `3abb886752d11b85cd17115d51f2427f9a21f203`. The updated manifest covers 550 versions: 427 encoding matches, 35 exact matches, 88 unresolved. This identifies the new release without replaying it or changing production history. The 88 unresolved sources and branch replay remain release blockers.
