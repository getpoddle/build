# P1 — unified decision orchestration (first slice)

One registration and one correlation ID. Existing workflow creation, queue, evidence preflight and bundle readers remain the source of truth.

1. POST /v1/decisions with workflow=analysis or governance and an Idempotency-Key UUID.
2. GET /v1/decisions?request_id=UUID until terminal status. Existing status retrieval does not trigger AI execution.
3. GET /v1/decisions?request_id=UUID&include=analysis,decision_trail,evidence_verification,reported_outcomes returns one decision plus selected sections and the original request_id. The alternate decision_id form remains supported. Use either identifier, not both.

The Developer portal can optionally retrieve the selected unified record once after analysis completes, using the same restricted credential and explicit acknowledgement of read usage. There is no automatic resubmission, no hidden extra capability, and no retry of a metered bundle. Each selected section is licence/scope/runtime checked; any failure rolls back metered reservations and returns no partial record. Polling remains separate and does not repeatedly meter the bundle.

The recorded synthesis, evidence and outcomes are not approval or proof of execution. This slice does not yet orchestrate binding independent approvals, positive execution permits, independent evidence verification, Quick Analysis as an alternate execution mode, post-execution measurements, durable notifications or a full automated lifecycle. Those remain next slices; do not activate production flags before isolated Frankfurt validation. No changes to PoddleUS.
