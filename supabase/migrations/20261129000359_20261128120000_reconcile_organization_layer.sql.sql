/*
# Reconcile organization-layer schema drift (Phase 1, task 1)

## 1. Why this migration exists
A Phase 0 audit found that the organization governance layer exists in the
live database but has NO tracked migration (it was applied out-of-band).
This migration captures those structures so a fresh database rebuilt from
migrations matches production. It is fully idempotent: on the live database
every statement is a no-op (tables/constraints/policies already exist, so
they are skipped or replaced identically); on a fresh database it creates
everything from scratch.

## 2. New tables (created only on a fresh database; unchanged on live)
- `organizations`: id, name, slug (unique), owner_id -> profiles(id) ON DELETE
  CASCADE, require_approval_for_commit boolean NOT NULL DEFAULT false,
  created_at, updated_at.
- `organization_members`: id, organization_id -> organizations CASCADE,
  user_id -> profiles CASCADE, role CHECK (owner|admin|member) DEFAULT 'member',
  UNIQUE (organization_id, user_id), created_at.
- `organization_invites`: id, organization_id -> organizations CASCADE,
  invited_email, token uuid UNIQUE DEFAULT gen_random_uuid(),
  invited_by -> profiles CASCADE, role CHECK (owner|admin|member),
  expires_at DEFAULT now()+7 days, accepted_at, created_at.
- `decision_approvals`: id, workspace_id -> workspaces CASCADE,
  organization_id -> organizations CASCADE, requested_by -> profiles CASCADE,
  status CHECK (pending|approved|rejected) DEFAULT 'pending',
  reviewed_by -> profiles ON DELETE SET NULL, reviewed_at, notes, created_at,
  consumed_at.

## 3. Functions (replaced with definitions identical to the live database)
- `get_organization_role(org_id, uid)` — SECURITY DEFINER role lookup with
  membership-based disclosure restriction (caller sees own role or roles
  within a shared organization).
- `create_organization(p_name)` — creates an organization + owner membership,
  returns TABLE(id, name, slug).
- `create_organization_invite(org_id, email, role)` — owner/admin only,
  returns TABLE(id, token).
- `accept_organization_invite(token)` — email-bound, expiring invite
  acceptance; idempotent for existing members.
- `update_organization_member_role(org_id, user_id, role)` — owner only;
  cannot change owner roles; void.
- `remove_organization_member(org_id, user_id)` — owner only; cannot remove
  the owner; void.
- `notify_organization_invite_accepted()` — trigger function notifying the
  inviter when an invite is accepted; void.

## 4. Security (identical to live)
- RLS enabled on all four tables.
- 11 policies copied verbatim from the live database — none weakened:
  organizations (member SELECT, owner UPDATE, owner INSERT);
  organization_members (member SELECT, owner/admin INSERT with role
  restrictions, owner/admin DELETE without touching owners);
  organization_invites (owner/admin SELECT and DELETE);
  decision_approvals (member SELECT, member INSERT with requested_by check,
  org-owner/admin or domain-owner UPDATE).
- Table grants replicate the live posture: ALL to anon, authenticated and
  service_role. Anon has no RLS policies so it can never read or write rows;
  RLS does the enforcement.
- Function EXECUTE grants replicate the live posture: revoked from PUBLIC/anon,
  granted to authenticated (and service_role). `create_organization_invite`
  keeps its live restriction (service_role only), matching current behavior.

## 5. Important notes
1. No rows are inserted, updated, or deleted. Nothing is dropped.
2. The migration is safe to re-run: CREATE TABLE IF NOT EXISTS, indexes and
   triggers use IF NOT EXISTS / DROP-then-CREATE, policies are dropped and
   recreated identically, and CREATE OR REPLACE keeps every function
   signature unchanged.
3. Live-behavior observation (unchanged by this migration): the four org
   tables carry table-level grants to anon. This is safe only because RLS
   has no anon policies; recorded in the Phase 1 report.
*/

-- ── 1. Tables ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  owner_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  require_approval_for_commit boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS organization_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  invited_by uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS decision_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz
);

-- ── 2. Indexes ────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_organization_members_org_id ON organization_members (organization_id);
CREATE INDEX IF NOT EXISTS idx_organization_members_user_id ON organization_members (user_id);
CREATE INDEX IF NOT EXISTS idx_org_invites_org_id ON organization_invites (organization_id);
CREATE INDEX IF NOT EXISTS idx_org_invites_token ON organization_invites (token);
CREATE INDEX IF NOT EXISTS idx_decision_approvals_org_id ON decision_approvals (organization_id);
CREATE INDEX IF NOT EXISTS idx_decision_approvals_workspace_id ON decision_approvals (workspace_id);

-- ── 3. RLS ────────────────────────────────────────────────────────────────

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE decision_approvals ENABLE ROW LEVEL SECURITY;

-- organizations
DROP POLICY IF EXISTS "Authenticated users can create an organization" ON organizations;
CREATE POLICY "Authenticated users can create an organization"
ON organizations FOR INSERT TO authenticated
WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Org members can view their organization" ON organizations;
CREATE POLICY "Org members can view their organization"
ON organizations FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM organization_members
  WHERE organization_members.organization_id = organizations.id
    AND organization_members.user_id = auth.uid()
));

DROP POLICY IF EXISTS "Org owners can update their organization" ON organizations;
CREATE POLICY "Org owners can update their organization"
ON organizations FOR UPDATE TO authenticated
USING (get_organization_role(id, auth.uid()) = 'owner')
WITH CHECK (get_organization_role(id, auth.uid()) = 'owner');

-- organization_members
DROP POLICY IF EXISTS "Org members can view membership list" ON organization_members;
CREATE POLICY "Org members can view membership list"
ON organization_members FOR SELECT TO authenticated
USING (get_organization_role(organization_id, auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Org owners/admins can add members" ON organization_members;
CREATE POLICY "Org owners/admins can add members"
ON organization_members FOR INSERT TO authenticated
WITH CHECK (
  (get_organization_role(organization_id, auth.uid()) = 'owner'
    AND role IN ('owner','admin','member'))
  OR (get_organization_role(organization_id, auth.uid()) = 'admin'
    AND role = 'member')
);

DROP POLICY IF EXISTS "Org owners/admins can remove members" ON organization_members;
CREATE POLICY "Org owners/admins can remove members"
ON organization_members FOR DELETE TO authenticated
USING (
  (get_organization_role(organization_id, auth.uid()) = 'owner' AND role <> 'owner')
  OR (get_organization_role(organization_id, auth.uid()) = 'admin' AND role = 'member')
);

-- organization_invites
DROP POLICY IF EXISTS "Org admins can view invites" ON organization_invites;
CREATE POLICY "Org admins can view invites"
ON organization_invites FOR SELECT TO authenticated
USING (get_organization_role(organization_id, auth.uid()) IN ('owner','admin'));

DROP POLICY IF EXISTS "Org admins can delete invites" ON organization_invites;
CREATE POLICY "Org admins can delete invites"
ON organization_invites FOR DELETE TO authenticated
USING (get_organization_role(organization_id, auth.uid()) IN ('owner','admin'));

-- decision_approvals
DROP POLICY IF EXISTS "Org members can view decision approvals" ON decision_approvals;
CREATE POLICY "Org members can view decision approvals"
ON decision_approvals FOR SELECT TO authenticated
USING (get_organization_role(organization_id, auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Org members can request decision approval" ON decision_approvals;
CREATE POLICY "Org members can request decision approval"
ON decision_approvals FOR INSERT TO authenticated
WITH CHECK (
  requested_by = auth.uid()
  AND get_organization_role(organization_id, auth.uid()) IS NOT NULL
);

DROP POLICY IF EXISTS "Org admins or the decision owner can review approvals" ON decision_approvals;
CREATE POLICY "Org admins or the decision owner can review approvals"
ON decision_approvals FOR UPDATE TO authenticated
USING (
  get_organization_role(organization_id, auth.uid()) IN ('owner','admin')
  OR EXISTS (
    SELECT 1
    FROM workspaces w
    JOIN domain_owners d ON d.workspace_id = w.id AND d.category_key = w.decision_category
    WHERE w.id = decision_approvals.workspace_id
      AND (d.owner_user_id = auth.uid() OR d.backup_owner_user_id = auth.uid())
  )
);

-- ── 4. Role helper (live definition, disclosure-restricted) ───────────────

CREATE OR REPLACE FUNCTION get_organization_role(org_id uuid, uid uuid)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
SELECT om.role FROM organization_members om
WHERE om.organization_id = org_id AND om.user_id = uid
AND (
auth.uid() IS NULL
OR uid = auth.uid()
OR EXISTS (
SELECT 1 FROM organization_members c
WHERE c.organization_id = org_id AND c.user_id = auth.uid()
)
)
LIMIT 1;
$function$;

-- ── 5. Organization management RPCs (live definitions) ────────────────────

CREATE OR REPLACE FUNCTION create_organization(p_name text)
RETURNS TABLE(id uuid, name text, slug text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_base_slug text;
  v_slug text;
  v_suffix text;
  v_org_id uuid;
  v_attempt int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF trim(p_name) = '' THEN
    RAISE EXCEPTION 'Organization name cannot be empty';
  END IF;

  v_base_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := trim(both '-' from v_base_slug);
  IF v_base_slug = '' THEN
    v_base_slug := 'org';
  END IF;

  v_slug := v_base_slug;

  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM organizations o WHERE o.slug = v_slug);
    v_attempt := v_attempt + 1;
    IF v_attempt > 10 THEN
      RAISE EXCEPTION 'Could not generate a unique organization slug, please try a different name';
    END IF;
    v_suffix := substr(md5(random()::text), 1, 5);
    v_slug := v_base_slug || '-' || v_suffix;
  END LOOP;

  INSERT INTO organizations (name, slug, owner_id)
  VALUES (trim(p_name), v_slug, v_uid)
  RETURNING organizations.id INTO v_org_id;

  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_org_id, v_uid, 'owner');

  RETURN QUERY SELECT v_org_id, trim(p_name), v_slug;
END;
$function$;

CREATE OR REPLACE FUNCTION create_organization_invite(p_organization_id uuid, p_email text, p_role text DEFAULT 'member')
RETURNS TABLE(id uuid, token uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_caller_role text;
  v_id uuid;
  v_token uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  v_caller_role := public.get_organization_role(
    p_organization_id,
    v_uid
  );

  IF v_caller_role NOT IN ('owner', 'admin')
     OR v_caller_role IS NULL THEN
    RAISE EXCEPTION
      'Only organization owners or admins can invite members';
  END IF;

  IF p_role NOT IN ('owner', 'admin', 'member')
     OR p_role IS NULL THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  IF p_role IN ('owner', 'admin')
     AND v_caller_role <> 'owner' THEN
    RAISE EXCEPTION
      'Only organization owners can assign privileged roles';
  END IF;

  INSERT INTO public.organization_invites (
    organization_id,
    invited_email,
    role,
    invited_by
  )
  VALUES (
    p_organization_id,
    lower(trim(p_email)),
    p_role,
    v_uid
  )
  RETURNING
    organization_invites.id,
    organization_invites.token
  INTO v_id, v_token;

  RETURN QUERY SELECT v_id, v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION accept_organization_invite(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_invite record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('error', 'Not signed in');
  END IF;

  SELECT email INTO v_user_email FROM profiles WHERE id = v_uid;

  SELECT * INTO v_invite
  FROM organization_invites
  WHERE token = p_token
    AND expires_at > now()
    AND accepted_at IS NULL;

  IF v_invite IS NULL THEN
    RETURN jsonb_build_object('error', 'Invalid or expired invite');
  END IF;

  IF lower(v_user_email) IS DISTINCT FROM lower(v_invite.invited_email) THEN
    RETURN jsonb_build_object('error', 'This invite was sent to a different email address');
  END IF;

  IF EXISTS (
    SELECT 1 FROM organization_members
    WHERE organization_id = v_invite.organization_id AND user_id = v_uid
  ) THEN
    UPDATE organization_invites SET accepted_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('already_member', true, 'organization_id', v_invite.organization_id);
  END IF;

  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_invite.organization_id, v_uid, v_invite.role);

  UPDATE organization_invites SET accepted_at = now() WHERE id = v_invite.id;

  RETURN jsonb_build_object('organization_id', v_invite.organization_id);
END;
$function$;

CREATE OR REPLACE FUNCTION update_organization_member_role(p_organization_id uuid, p_user_id uuid, p_new_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_target_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF get_organization_role(p_organization_id, v_uid) != 'owner' THEN
    RAISE EXCEPTION 'Only the organization owner can change member roles';
  END IF;

  IF p_new_role NOT IN ('admin', 'member') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  SELECT role INTO v_target_role
  FROM organization_members
  WHERE organization_id = p_organization_id AND user_id = p_user_id;

  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Member not found';
  END IF;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Cannot change the role of the organization owner';
  END IF;

  UPDATE organization_members
  SET role = p_new_role
  WHERE organization_id = p_organization_id AND user_id = p_user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION remove_organization_member(p_organization_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_target_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF get_organization_role(p_organization_id, v_uid) != 'owner' THEN
    RAISE EXCEPTION 'Only the organization owner can remove members';
  END IF;

  SELECT role INTO v_target_role
  FROM organization_members
  WHERE organization_id = p_organization_id AND user_id = p_user_id;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Cannot remove the organization owner';
  END IF;

  DELETE FROM organization_members
  WHERE organization_id = p_organization_id AND user_id = p_user_id;
END;
$function$;

-- ── 6. Invite-accepted notification trigger (live definition) ─────────────

CREATE OR REPLACE FUNCTION notify_organization_invite_accepted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  org_name text;
  accepter_id uuid;
  accepter_name text;
BEGIN
  IF OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL THEN
    SELECT name INTO org_name FROM organizations WHERE id = NEW.organization_id;

    SELECT om.user_id, p.full_name
    INTO accepter_id, accepter_name
    FROM organization_members om
    JOIN profiles p ON p.id = om.user_id
    WHERE om.organization_id = NEW.organization_id
      AND lower(p.email) = lower(NEW.invited_email)
    ORDER BY om.created_at DESC
    LIMIT 1;

    INSERT INTO notifications (user_id, type, title, content, related_id, related_type, actor_id)
    VALUES (
      NEW.invited_by,
      'organization_invite_accepted',
      'Invite accepted',
      COALESCE(accepter_name, NEW.invited_email) || ' accepted your invitation to join ' || COALESCE(org_name, 'your organization'),
      NEW.organization_id,
      'organization',
      accepter_id
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_organization_invite_accepted ON organization_invites;
CREATE TRIGGER trg_notify_organization_invite_accepted
AFTER UPDATE ON organization_invites
FOR EACH ROW EXECUTE FUNCTION notify_organization_invite_accepted();

-- ── 7. Grants (replicating the live posture exactly) ──────────────────────

GRANT ALL ON organizations TO anon, authenticated, service_role;
GRANT ALL ON organization_members TO anon, authenticated, service_role;
GRANT ALL ON organization_invites TO anon, authenticated, service_role;
GRANT ALL ON decision_approvals TO anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION get_organization_role(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_organization_role(uuid, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION create_organization(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_organization(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION create_organization_invite(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_organization_invite(uuid, text, text) TO service_role;

REVOKE EXECUTE ON FUNCTION accept_organization_invite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION accept_organization_invite(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION update_organization_member_role(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION update_organization_member_role(uuid, uuid, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION remove_organization_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION remove_organization_member(uuid, uuid) TO authenticated, service_role;
