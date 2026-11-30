#!/usr/bin/env bash
#
# Poddle AI pre-deployment verification gate.
#
# Every change must pass this script before it is reported as deployment-ready.
# A successful build against an existing node_modules is NOT sufficient: step 2
# reinstalls everything from the lockfile, which is what the Netlify build
# environment does. See docs/PRE_DEPLOYMENT_VERIFICATION.md for the standard.
#
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "" >&2
  echo "PRE-DEPLOYMENT CHECK FAILED: $1" >&2
  echo "Do NOT report this change as deployment-ready." >&2
  exit 1
}

echo "==> [1/6] Dependency compatibility: no peer-dependency bypass flags"
for f in .npmrc "$HOME/.npmrc"; do
  if [ -f "$f" ] && grep -Eiq '^[[:space:]]*(legacy-peer-deps|force)[[:space:]]*=' "$f"; then
    fail "$f enables legacy-peer-deps/force. Peer conflicts must be fixed by pinning compatible versions, never bypassed."
  fi
done
if [ -n "${npm_config_legacy_peer_deps:-}" ] || [ -n "${npm_config_force:-}" ]; then
  fail "npm_config_legacy_peer_deps or npm_config_force is set in the environment. Unset it and re-run."
fi
echo "    OK: no bypass flags found."

echo "==> [2/6] Clean isolated install (npm ci, dev dependencies included)"
echo "    This wipes node_modules and installs strictly from package-lock.json,"
echo "    so a package.json / package-lock.json desync fails here, not on Netlify."
npm ci --include=dev || fail "npm ci failed. The lockfile is out of sync with package.json, or a dependency conflict exists. Fix the versions; do NOT use --force or --legacy-peer-deps."
echo "    OK: clean install succeeded with strict peer resolution."

echo "==> [3/6] Test dependencies classified as devDependencies"
node -e '
const pkg = require("./package.json");
const testOnly = ["vitest", "@vitest/coverage-v8", "jsdom",
  "@testing-library/dom", "@testing-library/react",
  "@testing-library/jest-dom", "@testing-library/user-event"];
const misplaced = testOnly.filter((d) => d in (pkg.dependencies || {}));
if (misplaced.length) {
  console.error("FAIL: these test-only packages are in \"dependencies\": " + misplaced.join(", "));
  process.exit(1);
}
console.log("    OK: all test-only packages are in devDependencies.");
' || fail "Test-only packages must live in devDependencies."

echo "==> [4/6] TypeScript verification"
npm run typecheck || fail "TypeScript check failed."

echo "==> [5/6] Full automated test suite"
TEST_OUTPUT="$(mktemp)"
npm test > "$TEST_OUTPUT" 2>&1 || { cat "$TEST_OUTPUT"; fail "Test suite failed."; }
cat "$TEST_OUTPUT"
SUMMARY="$(grep -E 'Tests +[0-9]+ (passed|failed)' "$TEST_OUTPUT" | tail -1 || true)"
SKIPPED="$(echo "$SUMMARY" | grep -oE '[0-9]+ skipped' || true)"
TODO="$(echo "$SUMMARY" | grep -oE '[0-9]+ todo' || true)"
echo ""
echo "    Suite summary: ${SUMMARY:-unavailable}"
[ -n "$SKIPPED" ] && echo "    NOTE — skipped tests to report: $SKIPPED"
[ -n "$TODO" ] && echo "    NOTE — outstanding test todos to report: $TODO"

echo "==> [6/6] Production build (same command as the Netlify build)"
npm run build > /dev/null || fail "Production build failed."
echo "    OK: production build succeeded."
echo ""
echo "ALL PRE-DEPLOYMENT CHECKS PASSED."
echo "Before reporting deployment-ready, also report: ${SKIPPED:-0 skipped} / ${TODO:-0 todo} from the suite, and complete the manual browser checklist in docs/PRE_DEPLOYMENT_VERIFICATION.md."
