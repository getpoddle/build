# Enterprise API response presentation

The developer portal now renders API responses as a read-only decision record using the app's light theme tokens (white surfaces, slate text, violet accent) and the Decision Record page's overview/section pattern. The same browser-side renderer is used by integrated workflows, unified record retrieval, individual APIs, agent review, evidence review, and outcome reporting.

- Overview presents decision context and metadata, returned synthesis and advisory recommendation, preflight status, and available sections. Analysis, Evidence, Review, Results, and History appear only when their data was returned. Agent perspectives, consensus, conflicts, blind spots, recommendations and action items are shown when the War Room supplies them.
- Other capabilities render actual returned records, including policies, relationships, evidence, exposures, outcome measurements, and historical events. Empty and unavailable sections are explicit; page counts are not organization-wide totals.
- The API cannot establish positive execution authorization. Recorded lifecycle status, preflight, reviewer attestations, and historical bindings must not be interpreted as execution permission. Missing or omitted scope data is not inferred. A customer-reported outcome remains unverified.
- Existing JSON response details stay accessible. The renderer does not fetch, retry, store credentials, add product usage, change API response schemas, or invoke app approval controls. Response strings are inserted as text, not markup.
- A no-key illustrative preview is linked from the decision record at `/developers/response-preview.html`. This is sample data, not a sandbox or live result.
- The portal remains a developer testing surface, not a production credential dashboard. Customer integrations must keep production credentials server-side. The additional static assets ship with the existing portal; no new API or database migration.
- Automated Node tests cover section mapping, empty/unavailable states, safe text, the deny/review-only model, and caller wiring.
