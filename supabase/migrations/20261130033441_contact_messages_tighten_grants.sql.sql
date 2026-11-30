/*
# Contact messages: restrict legacy broad grants

1. Summary
   The `contact_messages` table was created before the platform's
   least-privilege grant convention and carries legacy table-owner style
   privileges for `anon` and `authenticated` (including UPDATE and DELETE).
   Row Level Security already blocks any actual non-admin read or write, but
   the defense-in-depth convention used across this project is to grant only
   the privileges each role legitimately needs.

2. Security changes
   - Revoke all privileges on `contact_messages` from `anon` and
     `authenticated`, then re-grant exactly what the application uses:
       * anon + authenticated: INSERT on submission columns only.
       * authenticated: SELECT (RLS then narrows rows to platform admins)
         and column-level UPDATE on admin-managed fields only.
   - No DELETE grant is granted to either role: contact enquiries are never
     deletable through the Data API.
   - `service_role` keeps full access for the edge function.

3. Notes
   - No data is read, written, or destroyed. Pure privilege hardening.
*/

REVOKE ALL ON public.contact_messages FROM anon, authenticated;

GRANT INSERT (email, message, user_id, full_name, company_name, job_title, category, subject, status)
  ON public.contact_messages TO anon, authenticated;

GRANT SELECT ON public.contact_messages TO authenticated;
GRANT UPDATE (status, internal_notes, assigned_owner, follow_up_date, updated_at)
  ON public.contact_messages TO authenticated;
