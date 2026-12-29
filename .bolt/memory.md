# Project memory

## Product intent & audience

- Poddle (live at poddleme.com): enterprise accountability layer for AI and organizational decisions, built on Supabase (Frankfurt backend is primary infrastructure).
- Core surfaces: Governance Dashboard, Decision Ledger (institutional memory), Decision Trail/audit, Approvals, Assurance, Exposure, Outcome Intelligence, Agent Workforce, Pattern Intelligence.
- Audience is executive/enterprise users; the governance dashboard now opens on an "Executive" tab aggregating accountability metrics, unresolved risks, outstanding approvals, overdue outcome evaluations, and decision patterns — every metric from real data and deep-linked to underlying records.

## Brand personality & voice

- Production-grade, not template-feeling (per `.bolt/prompt`); interface text uses clear human-readable labels (e.g. "X of Y approvers selected"), never raw IDs or event-type codes.
- Honest attribution in UI: imported decisions labelled "Imported — provenance self-reported"; unverified claims and missing reviews are surfaced, not hidden.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons, react-query conventions; TypeScript throughout.
- Decision lifecycle strip (intake → analysis → evidence review → deliberation → authorization → decision record → outcome evaluation → institutional memory) appears on both the Executive tab (clickable, live counts) and the Decision Ledger header (showing current stage) — reuse this pattern for lifecycle continuity.
- Approval panel: selectable approver rows with visible checkbox; selected rows get distinct background, green border, checkmark; submission disabled until ≥ 2 approvers with a live counter.
- Name fallback chain: full name → first/last → username → "Member ID" + 8-char identifier.
- Reuse existing navigation, shared Bars/Donut components, and deep-link cards rather than new layouts; components must be rendered in active routes to count as done.

## Decisions, constraints & rationale

- Do not modify Supabase approval RPCs, approval/security logic, RLS, or authorization rules; do not change production auth or billing; preserve Frankfurt backend.
- Do not recreate/reapply applied migrations (including the Phase 1 confidential-evidence direct-storage lockdown, already in production; `20261130140100_storage_deny_direct_confidential_download.sql` is historical record only). Never auto-apply migrations.
- Do not introduce mock production data; all metrics must come from existing RPCs/tables: `get_organization_governance_dashboard`, `get_organization_pattern_intelligence`, `enterprise_api_organization_agent_grants`, shared assurance engine.
- Do not modify PoddleUS.
- Delegation of Authority remains unapplied/flag-off; Executive tab excludes authority-grant metrics accordingly.
- Account deletion: no literal suspended status; state is non-null `profiles.deletion_requested_at` with the `cleanup-expired-account-deletions` cron disabled. UI must state deletion is suspended, data intact, recovery via explicit Restore within 7 days (signing in alone does not restore).
- Ownership transfer: unresolved/expired requests block new ones; expired requests stay visible and cancellable; `ownership_transfer_requests` is participant-only readable so pending cards may be hidden from other viewers.
- Approval rights are separate from platform administration (audited lifecycle functions only); approver eligibility enforced server-side (workspace owners/admins only).
- Institutional memory search covers title, rationale, category, origin, model, role, ID; filters for date range, category, review assessment, imported provenance; related-decision discovery currently matches recorded category only.
- Assurance hook exposes `refetch`; Executive tab shares the assurance engine's query key to avoid duplicate fetching.
- Build environment: `npx tsc -b` is the only type-check (vite build does not type-check). The previously noted pre-existing TS6133 errors in untouched files have been resolved; typecheck is fully clean.
- Project is not a Git repo; deployment is outside the assistant's control.

## Open questions & assumptions

- Live visual verification on poddleme.com not performed; deployment pipeline and Git repo setup unconfirmed (initializing a repo remains undecided).
- Whether a backend similarity index should replace category-only related-decision matching.
- Whether ordinary members should ever be eligible as approvers (product/policy question).
- Human-readable event-label mappings may need expansion as new event types are added.