/*
# Enterprise licence enquiries

1. Purpose
   Poddle AI is moving from public self-serve pricing to enterprise, quote-based
   licensing. Prospects submit an enterprise enquiry through a public form.
   Submissions are commercial-in-confidence: readable only by platform
   administrators.

2. New Tables
   - `enterprise_enquiries`
     - `id` (uuid, primary key) — enquiry reference.
     - `full_name` (text, not null) — contact name.
     - `work_email` (text, not null) — contact email.
     - `company_name` (text, not null) — company.
     - `job_title` (text, nullable) — job title.
     - `organization_size` (text, not null) — selected range (e.g. "1-10").
     - `country` (text, not null) — country.
     - `estimated_users` (text, not null) — estimated number of users.
     - `primary_use_case` (text, not null) — primary use case.
     - `governance_requirements` (text, nullable) — governance/security requirements.
     - `implementation_timeline` (text, nullable) — expected implementation timeline.
     - `additional_info` (text, nullable) — additional context.
     - `user_id` (uuid, nullable) — linking to the submitter's account when signed in.
     - `ip_hash` (text, nullable) — salted hash of the submitter's IP for abuse
       analysis; raw IPs are never stored.
     - `status` (text, not null, default 'new') — new / in_review / qualified / closed.
     - `created_at` (timestamptz) — submission time.

3. New Functions
   - `record_enterprise_enquiry_rate_limit(p_ip_hash text, p_window_minutes int, p_max int)`
     SECURITY DEFINER: sliding-window rate limiting for enquiry submissions.
     Returns TRUE when under the limit (and records this attempt); FALSE when over.
     Uses a dedicated table `enterprise_enquiry_rate_limits` keyed on ip_hash;
     rows older than 24h are pruned opportunistically. Executable by `anon` and
     `authenticated` (the public form calls it before inserting).

4. Security
   - RLS enabled on both tables.
   - NO insert/select/update/delete policy is granted to `anon` or
     `authenticated` on `enterprise_enquiries`: the table is intentionally
     unreachable through the Data API. Writes happen only via the
     `submit-enterprise-enquiry` edge function using the service role; reads
     happen only via the admin surface using the service role. This makes
     "authorized platform administrators only" a server-side guarantee, not a
     UI courtesy.
   - `enterprise_enquiry_rate_limits` likewise has no Data API policies; only
     the SECURITY DEFINER function touches it (function owner rights bypass RLS
     for its internal access).
   - Grants: SELECT/INSERT on `enterprise_enquiries` and both tables' usage
     granted to `service_role` only.

5. Important Notes
   - Enquiry contents may include commercial requirements; treat as
     confidential. Status transitions (in_review/qualified/closed) are made by
     admins through service-role tooling only.
   - No existing tables or authorization logic were modified.
*/

-- ─── Enquiries: confidential, service-role only ─────────────────────────────
CREATE TABLE IF NOT EXISTS enterprise_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  work_email text NOT NULL,
  company_name text NOT NULL,
  job_title text,
  organization_size text NOT NULL,
  country text NOT NULL,
  estimated_users text NOT NULL,
  primary_use_case text NOT NULL,
  governance_requirements text,
  implementation_timeline text,
  additional_info text,
  user_id uuid,
  ip_hash text,
  status text NOT NULL DEFAULT 'new',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE enterprise_enquiries ENABLE ROW LEVEL SECURITY;

-- Deliberately NO policies for anon/authenticated: Data API access is denied
-- by default; only the service role (edge function) may touch this table.

GRANT SELECT, INSERT ON enterprise_enquiries TO service_role;

CREATE TABLE IF NOT EXISTS enterprise_enquiry_rate_limits (
  ip_hash text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ip_hash, attempted_at)
);

ALTER TABLE enterprise_enquiry_rate_limits ENABLE ROW LEVEL SECURITY;

-- No policies: reached only through the SECURITY DEFINER function below.

-- ─── Rate limiting helper ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.record_enterprise_enquiry_rate_limit(
  p_ip_hash text,
  p_window_minutes int,
  p_max int
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_window_start timestamptz;
  v_count int;
BEGIN
  IF p_ip_hash IS NULL OR length(p_ip_hash) = 0 THEN
    RETURN FALSE;
  END IF;

  DELETE FROM enterprise_enquiry_rate_limits
  WHERE attempted_at < now() - interval '24 hours';

  SELECT count(*) INTO v_count
  FROM enterprise_enquiry_rate_limits
  WHERE ip_hash = p_ip_hash
    AND attempted_at >= now() - make_interval(mins => p_window_minutes);

  IF v_count >= p_max THEN
    RETURN FALSE;
  END IF;

  INSERT INTO enterprise_enquiry_rate_limits (ip_hash) VALUES (p_ip_hash);
  RETURN TRUE;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.record_enterprise_enquiry_rate_limit(text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_enterprise_enquiry_rate_limit(text, int, int) TO anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON enterprise_enquiry_rate_limits TO service_role;