-- Only isolated CI: minimal native ownership/approval prerequisites.
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS banned_until timestamptz;
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY);
CREATE TABLE public.workspace_members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid,user_id uuid,role text,joined_at timestamptz DEFAULT now(),UNIQUE(workspace_id,user_id));
CREATE TABLE public.decision_multi_approvals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid,version_id uuid,approval_cycle integer,approver_user_id uuid,outcome text);
ALTER TABLE public.decision_approval_requests ADD COLUMN approver_user_id uuid;
CREATE TRIGGER guard_workspace_organization BEFORE INSERT OR UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.guard_workspace_organization();
-- Deliberately permissive baseline to exercise the new restrictive RLS and trigger protections.
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_workspace_access ON public.workspaces FOR ALL TO authenticated USING(true) WITH CHECK(true);
GRANT SELECT,UPDATE,DELETE ON public.workspaces TO authenticated;
ALTER TABLE public.decision_lifecycles ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_lifecycle_access ON public.decision_lifecycles FOR ALL TO authenticated USING(true) WITH CHECK(true);
GRANT SELECT,UPDATE ON public.decision_lifecycles TO authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.enforce_membership_owner_consistency()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE rid uuid; actual_owner uuid; bad boolean;
BEGIN
 IF TG_TABLE_NAME='organization_members' THEN
  IF TG_OP='DELETE' THEN rid:=OLD.organization_id; ELSE rid:=NEW.organization_id; END IF;
  SELECT owner_id INTO actual_owner FROM public.organizations WHERE id=rid FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=rid AND ((role='owner') IS DISTINCT FROM (user_id=actual_owner))) OR NOT EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=rid AND user_id=actual_owner AND role='owner') INTO bad;
 ELSE
  IF TG_OP='DELETE' THEN rid:=OLD.workspace_id; ELSE rid:=NEW.workspace_id; END IF;
  SELECT owner_id INTO actual_owner FROM public.workspaces WHERE id=rid FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=rid AND ((role='owner') IS DISTINCT FROM (user_id=actual_owner))) OR NOT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=rid AND user_id=actual_owner AND role='owner') INTO bad;
 END IF;
 IF bad THEN RAISE EXCEPTION 'Membership owner must match resource owner' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $function$;
CREATE CONSTRAINT TRIGGER enforce_workspace_membership_owner AFTER INSERT OR DELETE OR UPDATE ON public.workspace_members DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_membership_owner_consistency();
