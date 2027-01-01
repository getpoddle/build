# Enterprise API live verification

Run after PR #46 is deployed. The script does not use mock production responses; unit tests use isolated synthetic fixtures.

```sh
node scripts/check-enterprise-api-live.mjs
```

This checks the API hostname redirect, OpenAPI document, unauthenticated JSON rejection and first-party browser preflight. It does not call AI or create records.

For authenticated access use an authorized test organization's API key in a local environment variable. Do not place the key in chat, shell command arguments, a repository, or files committed to source control. For Bash, this prompts without display:

```sh
read -rs -p "Poddle test API key: " PODDLE_API_KEY; echo
export PODDLE_API_KEY
node scripts/check-enterprise-api-live.mjs --authenticated
```

The authenticated check reads the access snapshot only and never prints organization details or raw results. It does not prove that AI runtime, billing or every capability works.

Only on a designated test organization, with explicit agreement to create a synthetic decision and consume licensed AI/quota:

```sh
PODDLE_CONFIRM_TEST_ACCOUNT=1 node scripts/check-enterprise-api-live.mjs --authenticated --unified-test
```

This sends one unified workflow POST, reuses the existing workflow client and polls boundedly by the original request ID. It asserts completed advisory analysis and no execution authorization. It never retries POST. If it times out, recover by the printed request ID:

```sh
PODDLE_REQUEST_ID=YOUR_REQUEST_UUID node scripts/check-enterprise-api-live.mjs --authenticated --recover
unset PODDLE_API_KEY
```

Do not resubmit after an ambiguous response. Polls may consume quota. This does not activate execution permits, alter billing or modify Frankfurt configurations. Full launch validation still requires controlled tests of real licence enforcement, metering, billing, and organization isolation.
