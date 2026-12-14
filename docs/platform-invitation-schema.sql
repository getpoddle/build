-- Review candidate: platform invitations, independent of organization membership.
CREATE TABLE public.platform_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 invited_email text NOT NULL CHECK (invited_email = lower(btrim(invited_email)) AND length(invited_email) BETWEEN 3 AND 254),
 token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
 invited_by uuid NOT NULL REFERENCES auth.users(id),
 access_type text NOT NULL CHECK (access_type IN ('complimentary','demonstration')),
 enable_war_room boolean NOT NULL,
 licence_days integer NOT NULL CHECK (licence_days BETWEEN 1 AND 365),
 authorized_users integer NOT NULL CHECK (authorized_users BETWEEN 1 AND 10000),
 max_workspaces integer NOT NULL CHECK (max_workspaces BETWEEN 1 AND 10000),
 max_departments integer NOT NULL CHECK (max_departments BETWEEN 1 AND 10000),
 ai_session_limit integer NOT NULL CHECK (ai_session_limit BETWEEN 1 AND 1000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
 revoked_at timestamptz,
 accepted_at timestamptz,
 accepted_by uuid REFERENCES auth.users(id),
 organization_id uuid REFERENCES public.organizations(id),
 delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','submitted','failed')),
 CHECK (expires_at > created_at),
 CHECK ((accepted_at IS NULL AND accepted_by IS NULL AND organization_id IS NULL) OR (accepted_at IS NOT NULL AND accepted_by IS NOT NULL AND organization_id IS NOT NULL)),
 CHECK (revoked_at IS NULL OR accepted_at IS NULL)
);
ALTER TABLE public.platform_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.platform_invitations TO service_role;
CREATE INDEX platform_invitations_email_idx ON public.platform_invitations(invited_email, expires_at) WHERE accepted_at IS NULL AND revoked_at IS NULL;
-- Do not enable signup until atomic acceptance, entitlement provisioning and email delivery are implemented.
