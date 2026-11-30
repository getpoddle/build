/*
# Enterprise Enquiry Sales Pipeline

1. Plain-English summary
   Adds the sales-workflow fields the platform administration dashboard needs
   to manage enterprise enquiries through the licensing pipeline: an enquiry
   status, internal sales notes, an assigned sales owner, and a follow-up date.
   Also makes the enquiries readable and manageable by explicitly authorized
   platform administrators (rows in the `admins` table) directly through the
   Data API, while ordinary signed-in users and anonymous visitors remain
   completely locked out.

2. Modified tables
   - `enterprise_enquiries`
     - `status` extended with named check allowing the full pipeline:
       new, contacted, qualified, demo_scheduled, pilot, proposal_sent,
       negotiation, closed_won, closed_lost.
     - `internal_notes` (text, nullable) — private sales notes, never shown
       to the enquirer.
     - `assigned_owner` (uuid, nullable) — references `admins(id)`; the
       platform administrator who owns the follow-up.
     - `follow_up_date` (date, nullable) — next follow-up reminder.
     - `updated_at` (timestamptz, default now()) — last pipeline change.

3. Security changes
   - Row Level Security stays ENABLED on both enquiry tables.
   - New policies on `enterprise_enquiries` for SELECT, UPDATE, INSERT
     (audit) restricted `TO authenticated` and requiring
     `EXISTS (SELECT 1 FROM admins WHERE admins.id = auth.uid())`.
     Anonymous visitors and ordinary organization administrators/members
     have no policy, so the Data API rejects their access.
   - `enterprise_enquiry_rate_limits` remains without any public policy —
     service-role only.
   - Existing grants were previously restricted: only `service_role` (plus
     table owner) held privileges. This migration grants SELECT and UPDATE
     to `authenticated` only — RLS then narrows rows to platform admins.
     No INSERT/DELETE grant is added for `authenticated`, so platform
     admins can review and update the pipeline but not create or destroy
     enquiry records through the Data API.
   - The existing `record_enterprise_enquiry_rate_limit` function and all
     approval/governance logic are untouched.

4. Important notes
   - The status column previously had no check constraint; one is added here.
     Existing rows default to 'new' and satisfy it.
   - Updates by admins are restricted to the sales-pipeline columns only via
     column-level UPDATE grant, so admins cannot rewrite the enquirer's
     submitted content.
*/

-- ── New columns ──
ALTER TABLE public.enterprise_enquiries
  ADD COLUMN IF NOT EXISTS internal_notes text,
  ADD COLUMN IF NOT EXISTS assigned_owner uuid REFERENCES public.admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS follow_up_date date,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- ── Status pipeline constraint (idempotent via named constraint) ──
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'enterprise_enquiries_status_check'
      AND conrelid = 'public.enterprise_enquiries'::regclass
  ) THEN
    ALTER TABLE public.enterprise_enquiries
      ADD CONSTRAINT enterprise_enquiries_status_check
      CHECK (status IN (
        'new','contacted','qualified','demo_scheduled','pilot',
        'proposal_sent','negotiation','closed_won','closed_lost'
      ));
  END IF;
END $$;

-- ── Admin-only Data API access (RLS + grants) ──
ALTER TABLE public.enterprise_enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Platform admins can view enterprise enquiries" ON public.enterprise_enquiries;
CREATE POLICY "Platform admins can view enterprise enquiries"
ON public.enterprise_enquiries FOR SELECT
TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
);

DROP POLICY IF EXISTS "Platform admins can update pipeline fields" ON public.enterprise_enquiries;
CREATE POLICY "Platform admins can update pipeline fields"
ON public.enterprise_enquiries FOR UPDATE
TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
);

DROP POLICY IF EXISTS "Platform admins can insert audit trail" ON public.enterprise_enquiries;
CREATE POLICY "Platform admins can insert audit trail"
ON public.enterprise_enquiries FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
);

-- Column-level UPDATE: pipeline fields only; submitted content is immutable.
GRANT SELECT ON public.enterprise_enquiries TO authenticated;
GRANT UPDATE (status, internal_notes, assigned_owner, follow_up_date, updated_at)
  ON public.enterprise_enquiries TO authenticated;

-- Rate-limit table stays service-role only; no grants or policies added.
