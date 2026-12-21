# Enterprise API and invitation UX acceptance

Frankfurt read-only check on 2026-12-21: one active account, one linked organization
with one eligible developer candidate, zero developer portal grants, eight current
enabled API entitlements. All public API products are marked enabled/runtime ready;
this is database configuration, not end-to-end live runtime health.

Platform invitation table had zero records. Organization invitation aggregate: 12
pending, 1 marked sent, 1 cancelled. These statuses do not prove inbox delivery.
The deployed platform invitation function version 9 is active, but the live
PLATFORM_INVITATIONS_ENABLED and Resend configuration cannot be established from
catalog counts. A UI build flag separately hid the send action. The existing
server release gate stays in place. The new list response exposes readiness only
to authenticated platform admins; it never exposes secrets.

The new API invitation action emails either a current, already-granted organization
member, or the account's existing technical/primary contact. It verifies active
account, contract, matching organization licence, and available entitlement.
It does not create credentials or send keys, and records provider submission
status in the existing enterprise audit log. App member access grants use the
existing tenant-bound RPC; API-only customers do not require a Poddle login.

## Release verification checklist

- Run Admin UX and Enterprise gateway workflows, including Deno check.
- Deploy the revised platform-invitations function to Frankfurt only after CI.
- As a signed-in platform admin, check platform invitation readiness. If the
  release is still disabled, validate onboarding and configure its server gate
  before enabling. Never bypass it from the frontend.
- Send one platform invitation to a controlled, unused email address; verify the
  inbox, acceptance link, registration and company creation. Revoke test access.
- Select an isolated enterprise test customer with an active licence; grant a
  designated member access and send the email. Verify the inbox, portal access,
  and that unrelated members are denied. For API-only customers send the separate
  setup email; verify receipt, then use an independently issued restricted key.
- Confirm provider-submitted is not displayed as delivered; track failures.
- Do not use a production API key in browsers or email.

No live customer grants, credentials, invitations, or database changes were made
during the audit. Live delivery and acceptance are not yet verified.

Automated local handler tests exercise platform readiness, invitation token hashing,
provider success/failure, existing member and API-only contact selection,
non-admin rejection, and no active entitlement rejection. They use synthetic
addresses and an in-memory provider, not a live email send.
