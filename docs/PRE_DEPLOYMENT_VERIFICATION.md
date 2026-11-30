# Pre-Deployment Verification Standard — Poddle AI

This is the release gate for every change to this repository. **No implementation
may be reported as deployment-ready until every step below has passed.**

Why this exists: on 2026-11-30 a dependency conflict (`@testing-library/jest-dom`
v8 requiring a vitest major the project does not use) failed the Netlify install
stage, even though the app had been building locally for days. The conflict was
created by installing packages with a bypass flag. Locally-installed
`node_modules` can hide dependency desync, peer conflicts, and missing
dependencies; a clean install from the lockfile cannot. This standard closes
that gap.

## The standard

1. **Verify dependency compatibility.** Peer-dependency conflicts are fixed by
   pinning compatible versions. **Never** use `--force` or `--legacy-peer-deps`
   to bypass a conflict — a bypassed conflict is a defect deferred to the
   deployment environment.
2. **Keep `package.json` and `package-lock.json` synchronized.** Any dependency
   change must be reflected in both, committed together.
3. **Clean install.** Run `npm ci --include=dev` (which deletes `node_modules`
   and installs strictly from the lockfile). This must succeed with strict peer
   resolution. A build that only works against pre-existing local
   `node_modules` is not sufficient.
4. **Run the complete automated test suite** (`npm test`) and report the
   outcome **including skipped tests and outstanding test todos** — these are
   disclosed in every deployment-readiness report, never hidden.
5. **Run TypeScript verification** (`npm run typecheck`).
6. **Run the production build** (`npm run build`) — the same command Netlify
   runs.
7. **Verify compatibility with the Netlify build environment:** the build
   command, publish directory (`dist`), and edge-functions path in
   `netlify.toml` must be unchanged and working; the clean install in step 3
   replicates Netlify's dependency-install behavior.
8. **Confirm test dependencies are classified as `devDependencies`** so they
   are never required at runtime and cannot break a production-only install.

## How to run it

One command runs the whole gate (steps 1–6 plus the checks from 8):

```
bash scripts/predeploy-verify.sh
```

The script fails loudly on the first failed step and explains what to fix.
Steps 7 and the browser checklist below are manual confirmations.

## CI/CD integration

- **Netlify:** the deploy pipeline runs the install and build stages itself; a
  failing `npm ci` there is the signal this standard exists to prevent. Keep
  the build command as `npx vite build` with publish path `dist` (see
  `netlify.toml`).
- **Every deployment-readiness report** must state the result of
  `scripts/predeploy-verify.sh` (typecheck, suite counts including
  skipped/todo, build) — a passing build alone is explicitly NOT sufficient
  evidence of readiness.
- When a Git repo / CI runner is added to this project, run
  `scripts/predeploy-verify.sh` as a required pre-merge and pre-deploy step.
  Until then, running the script locally before every deploy is mandatory.

## Deployment-readiness report template

```
- predeploy-verify.sh: PASS / FAIL
- Clean install (npm ci): OK
- Typecheck: <result>
- Tests: <N passed / N skipped / N todo> — skipped & todo explained below
- Production build: <result>
- Skipped tests / todos / unresolved warnings: <list or "none">
- Known limitations: <list or "none">
```

## Manual checks the tooling cannot cover

This project's tests run in a simulated browser (jsdom), not a real one. After
each deploy, verify in an actual browser at minimum: sign in, open a decision
record, run the approval flow end to end (submit → approve/reject), and check
the Decision Trail for the recorded events.

## Out of scope for the gate

This standard verifies the build and test pipeline only. It must never be used
to justify changes to application functionality, production data, or
authorization logic.
