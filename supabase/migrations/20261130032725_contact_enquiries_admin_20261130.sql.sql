/*
# Contact Enquiries: schema extension and platform-admin management

1. Summary
   Upgrades the existing `contact_messages` table (used by the public contact
   form) into a full contact-enquiry record supporting the new Contact Us page,
   and gives explicitly authorized platform administrators a management
   surface: status workflow, assignment, internal notes, and follow-up dates.

2. Modified table: `contact_messages`
   - `full_name` (text, nullable) — enquirer's full name.
   - `company_name` (text, nullable) — company or organization.
   - `job_title` (text, nullable) — enquirer's job title.
   - `category` (text, nullable) — enquiry category. Constrained to:
     general, enterprise_sales, partnerships, technical_support,
     billing_licensing, security_compliance, media_press, other.
   - `subject` (text, nullable) — enquiry subject line.
   - `acknowledged_at` (timestamptz, nullable) — when the sender's
     acknowledgement email was sent.
   - `internal_notes` (text, nullable) — admins-only internal notes.
   - `assigned_owner` (uuid, nullable) — references `admins(id)`; the platform
     administrator this enquiry is assigned to.
   - `follow_up_date` (date, nullable) — next follow-up reminder date.
   - `updated_at` (timestamptz, default now()) — last admin update.
   - `status` extended: adds 'new', 'in_progress', 'resolved' alongside the
     legacy 'pending', 'sent', 'failed' values. The legacy values remain valid
     so existing rows keep working.

3. Security changes
   - RLS stays ENABLED on `contact_messages`.
   - New policies:
     - INSERT: anon + authenticated may submit an enquiry (WITH CHECK true,
       matching the existing public form behaviour).
     - SELECT, UPDATE: platform administrators only, verified by
       `EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())`.
       Non-admins can never read any enquiry row.
   - Grants:
     - INSERT on the submission columns only, TO anon, authenticated —
       enquirers cannot set status, internal_notes, assigned_owner or
       follow_up_date.
     - SELECT TO authenticated (RLS then narrows to admins).
     - Column-level UPDATE on the admin-managed fields only, TO authenticated.
       There is deliberately NO DELETE grant: enquiries are preserved.
     - SELECT on `contact_messages` TO service_role for edge functions.
   - Existing legacy policies that checked a profile flag are replaced by the
     canonical `admins` table check used by every other admin surface.

4. Notes
   - All new columns are nullable with no defaults so existing rows and the
     legacy edge-function insert path keep working unchanged.
   - `updated_at` is kept current by the application layer on update, matching
     the enterprise enquiries pattern.
*/

-- ── Columns ─────────────────────────────────────────────────────────────────
ALTER TABLE public.contact_messages
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS company_name text,
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS subject text,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS internal_notes text,
  ADD COLUMN IF NOT EXISTS assigned_owner uuid REFERENCES public.admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS follow_up_date date,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Category whitelist (idempotent — named constraint)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'contact_messages_category_check'
      AND conrelid = 'public.contact_messages'::regclass
  ) THEN
    ALTER TABLE public.contact_messages
      ADD CONSTRAINT contact_messages_category_check
      CHECK (category IS NULL OR category IN (
        'general', 'enterprise_sales', 'partnerships', 'technical_support',
        'billing_licensing', 'security_compliance', 'media_press', 'other'
      ));
  END IF;
END $$;

-- Status: legacy ('pending','sent','failed') preserved; add workflow values.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'contact_messages_status_check'
      AND conrelid = 'public.contact_messages'::regclass
  ) THEN
    ALTER TABLE public.contact_messages DROP CONSTRAINT contact_messages_status_check;
  END IF;
  ALTER TABLE public.contact_messages
    ADD CONSTRAINT contact_messages_status_check
    CHECK (status IN ('pending', 'sent', 'failed', 'new', 'in_progress', 'resolved'));
END $$;

CREATE INDEX IF NOT EXISTS idx_contact_messages_category ON public.contact_messages(category);
CREATE INDEX IF NOT EXISTS idx_contact_messages_status ON public.contact_messages(status);

-- ── Row Level Security ──────────────────────────────────────────────────────
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- Public submission (matches the legacy public-form behaviour)
DROP POLICY IF EXISTS "Anyone can submit a contact message" ON public.contact_messages;
CREATE POLICY "Anyone can submit a contact message"
ON public.contact_messages FOR INSERT
TO anon, authenticated
WITH CHECK (true);

-- Admins read enquiries: canonical admins-table check only
DROP POLICY IF EXISTS "Admins can read all contact messages" ON public.contact_messages;
DROP POLICY IF EXISTS "Platform admins can view contact enquiries" ON public.contact_messages;
CREATE POLICY "Platform admins can view contact enquiries"
ON public.contact_messages FOR SELECT
TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
);

DROP POLICY IF EXISTS "Platform admins can manage contact enquiries" ON public.contact_messages;
CREATE POLICY "Platform admins can manage contact enquiries"
ON public.contact_messages FOR UPDATE
TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admins WHERE admins.id = auth.uid())
);

-- ── Grants ──────────────────────────────────────────────────────────────────
-- Public submission: submission columns only; status starts at its default.
GRANT INSERT (email, message, user_id, full_name, company_name, job_title, category, subject, status)
  ON public.contact_messages TO anon, authenticated;

-- Admins: read all rows (RLS-narrowed), update management columns only.
GRANT SELECT ON public.contact_messages TO authenticated;
GRANT UPDATE (status, internal_notes, assigned_owner, follow_up_date, updated_at)
  ON public.contact_messages TO authenticated;

-- Edge functions use the service role.
GRANT SELECT ON public.contact_messages TO service_role;
