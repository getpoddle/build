# Branded API release

Frankfurt only. Do not enable customer access during gateway rollout.

1. Merge only after gateway CI and existing build checks pass.
2. In Netlify configure api.poddleme.com as a custom domain alias for the gateway site. Use the DNS target displayed by Netlify; do not guess the target. Verify domain ownership and HTTPS certificate.
3. Verify /v1/decision-ledger without credentials returns JSON 401, unknown route returns JSON 404, and /developers/ serves documentation rather than the SPA.
4. Verify valid scoped test credentials, tenant isolation, quota and licence suspension. Verify actual hosting timeout and War Room duration. Do not expose production keys in the browser explorer.
5. Keep War Room synchronous contract until a durable queue, atomic reservation, worker claim, failure recovery and polling are implemented and tested. Never automatically retry ambiguous AI failures.
6. Rollback: revert gateway deployment or remove custom domain alias. Existing Frankfurt endpoints remain unchanged.

OpenAPI response schemas are generic until verified against actual backend responses. The branded domain is not live until DNS/TLS and HTTP smoke tests pass.
