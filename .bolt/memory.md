# Project memory

## Product intent & audience

- Supabase-backed web app (live at poddleme.com) with approval workflows requiring multiple independent approvers.
- Includes a decision trail / audit view showing approval events and organization-scoped membership.

## Brand personality & voice

- Production-grade, not template-feeling (per `.bolt/prompt`); UI expected to feel polished and complete.
- Interface text uses clear, human-readable labels (e.g. "X of Y approvers selected") rather than raw IDs or event-type codes.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons; TypeScript throughout.
- Approval panel: approver rows render as selectable list with visible checkbox + checkmark; selected rows get distinct background, green border, and checkmark.
- Multi-select approver view is shown by default.
- Submission disabled until ≥ 2 approvers selected; live counter shown.
- Name fallback chain: full name → first/last name → username → "Member ID" + 8-char identifier.
- Organization names resolved via authorized data; event types rendered as human-readable labels in Decision Trail.
- Components must be imported and rendered in active routes to count as done.
- Draft decision owners who cannot submit see exact reason (who may submit) and direct links to Governance/Evidence tabs to resolve blockers.
- Prominent "Submit for Approval" header button shown only to owners/admins, not plain members.

## Decisions, constraints & rationale

- Do not modify Supabase approval RPCs or existing approval/security logic; preserve RLS and authorization rules.
- Approver eligibility is enforced server-side, not just UI: only workspace owners/admins can be approvers in single, multi, and policy-required workflows. Plain members cannot be assigned as approvers.
- Approval rights are separated from platform administration: approval actions only move decision status through audited lifecycle functions; they cannot change roles, members, or org settings.
- Approvers securely access decisions they review via existing member-based workspace visibility; approval records are member-readable with guards against direct modification.
- Delegation of Authority: integration points exist only in prepared, unapplied migrations; not enabled or published.
- Reuse/modify existing live components directly; avoid creating separate unused components.
- Project is not a Git repo; deployment is outside the assistant's control.
- Tests pass (375 tests), `tsc` and production build pass after latest changes.

## Open questions & assumptions

- Live visual verification on poddleme.com could not be performed; deployment pipeline and Git repo setup unconfirmed.
- Whether a Git repo should be initialized remains undecided.
- Exact set of human-readable event-label mappings may need expansion as new event types are added.
- Whether ordinary members should ever be eligible as approvers (without admin privileges) is a product/policy question; current architecture requires owner/admin — any change would require database and authorization modifications not yet undertaken.