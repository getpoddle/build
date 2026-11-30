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

## Decisions, constraints & rationale

- Do not modify Supabase approval RPCs or existing approval/security logic; preserve RLS and authorization rules.
- Do not recreate or reapply already-applied backend migrations or redeploy Edge Functions.
- The confidential-evidence direct-storage lockdown (deny direct download on confidential objects) is ALREADY APPLIED to production. It was part of the applied Phase 1 storage lockdown; do not recreate or reapply it. The `.phase1-storage/migration/20261130140100_storage_deny_direct_confidential_download.sql` file is a historical record, not pending work.
- Account deletion: there is no literal ACCOUNT_DELETION_SUSPENDED status in the database. The state is a non-null `profiles.deletion_requested_at` while the `cleanup-expired-account-deletions` cron is disabled (verified inactive in live `cron.job`). UI must state automated deletion is suspended, data is not removed, and recovery uses the explicit Restore action within 7 days — signing in alone does not restore.
- Ownership transfer: unresolved (including expired) requests block new ones; the UI must keep expired requests visible and cancellable. `ownership_transfer_requests` is participant-only readable, so the pending card may legitimately be hidden from other viewers.
- Approval rights are separated from platform administration: approval actions only move decision status through audited lifecycle functions; they cannot change roles, members, or org settings.
- Approver eligibility is enforced server-side: only workspace owners/admins can be approvers.
- Delegation of Authority: integration points exist only in prepared, unapplied migrations; not enabled or published.
- Reuse/modify existing live components directly; avoid creating separate unused components.
- Project is not a Git repo; deployment is outside the assistant's control.
- Build environment: `npx tsc -b` is the only type-check (vite build does not type-check). Known pre-existing TS6133 unused-variable errors in untouched files (CreateWorkspace.tsx ×2, EnterpriseCommercial.tsx, Auth.tsx, GuestHome.tsx) are compiler errors, not warnings, and are not regressions.

## Open questions & assumptions

- Live visual verification on poddleme.com could not be performed; deployment pipeline and Git repo setup unconfirmed.
- Whether a Git repo should be initialized remains undecided.
- Exact set of human-readable event-label mappings may need expansion as new event types are added.
- Whether ordinary members should ever be eligible as approvers (without admin privileges) is a product/policy question.
