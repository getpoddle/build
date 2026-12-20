-- Review-only candidate, install after registration, policy/input-revision
-- candidates and native schema verification. No approval or execution grant.
BEGIN;
CREATE TABLE public.enterprise_api_adoption_release (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.enterprise_api_adoption_release(singleton) VALUES(true);
ALTER TABLE public.enterprise_api_adoption_release ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_adoption_release FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE public.enterprise_api_decision_adoptions (
 decision_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE RESTRICT,
 account_id uuid NOT NULL REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 organization_id uuid NOT NULL,
 adopted_by uuid NOT NULL,
 adopted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000)
);
ALTER TABLE public.enterprise_api_decision_adoptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enterprise_api_decision_adoptions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.enterprise_api_decision_adoptions TO service_role;
CREATE FUNCTION public.enterprise_api_adoption_receipt_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 RAISE EXCEPTION 'API decision adoption receipt is immutable' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_adoption_receipt_immutable() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER enterprise_api_adoption_receipt_immutable BEFORE UPDATE OR DELETE ON public.enterprise_api_decision_adoptions FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_adoption_receipt_immutable();

-- Internal invoker helper. No customer caller can probe another user or tenant.
CREATE FUNCTION public.enterprise_api_adoption_commercial_access(p_account uuid,p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.enterprise_accounts a
 JOIN public.enterprise_api_entitlements en ON en.account_id=a.id AND en.product_code='decision_ledger'
 JOIN public.enterprise_api_products p ON p.code=en.product_code
 JOIN public.enterprise_contracts c ON c.id=en.contract_id AND c.account_id=a.id
 JOIN public.enterprise_licences l ON l.account_id=a.id AND l.organization_id=a.organization_id AND l.contract_id=c.id
 WHERE a.id=p_account AND a.organization_id=p_org AND a.status='active'
 AND p.enabled AND p.runtime_ready AND en.enabled AND now() BETWEEN en.valid_from AND en.valid_until
 AND c.status='active' AND c.start_date<=current_date AND c.end_date>=current_date
 AND l.status='active' AND l.access_start<=current_date AND l.access_end>=current_date);
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_adoption_commercial_access(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.enterprise_api_adoption_user_eligible(p_workspace uuid,p_user uuid,p_require_admin boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.workspaces w
 JOIN public.organization_members m ON m.organization_id=w.organization_id AND m.user_id=p_user
 JOIN auth.users u ON u.id=m.user_id
 JOIN public.profiles pr ON pr.id=u.id
 WHERE w.id=p_workspace AND w.source='api' AND NOT w.is_public AND NOT w.is_encrypted
 AND (NOT p_require_admin OR m.role IN ('owner','admin'))
 -- A deposed custodian must not retain owner authority merely through the
 -- old workspace_members row. Other workspace members must remain org members.
 AND (w.owner_id IS DISTINCT FROM p_user OR m.role IN ('owner','admin'))
 AND NOT coalesce(u.is_anonymous,true) AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until<=now())
 AND public.enterprise_api_adoption_commercial_access(w.api_origin_account_id,w.organization_id));
$$;
REVOKE ALL ON FUNCTION public.enterprise_api_adoption_user_eligible(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Internal session check for the owner-assignment RPC, not a caller-supplied ID.
CREATE FUNCTION public.enterprise_api_adoption_session_user()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); session_text text:=auth.jwt()->>'session_id';
BEGIN
 IF actor IS NULL OR session_text IS NULL OR session_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
 WHERE s.id=session_text::uuid AND s.user_id=actor AND (s.not_after IS NULL OR s.not_after>now())
 AND NOT coalesce(u.is_anonymous,true) AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_adoption_session_user() FROM PUBLIC,anon,authenticated,service_role;

-- Keep the RLS helper out of the exposed Data API schema. It is not a
-- callable browser RPC and only authenticated RLS expressions need EXECUTE.
CREATE SCHEMA enterprise_governance_private;
REVOKE ALL ON SCHEMA enterprise_governance_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA enterprise_governance_private TO authenticated;
-- Scope existing RLS to current organization membership for API decisions;
-- legacy application records retain the preexisting policies. No identity parameter.
CREATE FUNCTION enterprise_governance_private.enterprise_api_native_workspace_access(p_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT CASE WHEN w.source='api' THEN
   public.enterprise_api_adoption_user_eligible(w.id,auth.uid(),w.owner_id IS NULL)
 ELSE true END FROM public.workspaces w WHERE w.id=p_workspace),false);
$$;
REVOKE ALL ON FUNCTION enterprise_governance_private.enterprise_api_native_workspace_access(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION enterprise_governance_private.enterprise_api_native_workspace_access(uuid) TO authenticated;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY enterprise_api_current_human_access ON public.workspaces AS RESTRICTIVE FOR ALL TO authenticated
 USING(source<>'api' OR enterprise_governance_private.enterprise_api_native_workspace_access(id))
 WITH CHECK(source<>'api' OR enterprise_governance_private.enterprise_api_native_workspace_access(id));
CREATE POLICY enterprise_api_no_anonymous_access ON public.workspaces AS RESTRICTIVE FOR ALL TO anon USING(source<>'api') WITH CHECK(source<>'api');
CREATE POLICY enterprise_api_canonical_no_human_delete ON public.workspaces AS RESTRICTIVE FOR DELETE TO authenticated USING(source<>'api');
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY enterprise_api_current_member_access ON public.workspace_members AS RESTRICTIVE FOR ALL TO authenticated
 USING(enterprise_governance_private.enterprise_api_native_workspace_access(workspace_id))
 WITH CHECK(enterprise_governance_private.enterprise_api_native_workspace_access(workspace_id));

-- Same owner field and membership shape the native app already uses; source,
-- API account, registration request and the creation log never change.
ALTER TABLE public.workspaces DROP CONSTRAINT workspaces_api_principal_check;
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_api_principal_check CHECK (
 (source='api' AND organization_id IS NOT NULL AND api_origin_account_id IS NOT NULL AND api_registration_request_id IS NOT NULL AND NOT is_public AND NOT is_encrypted)
 OR (source<>'api' AND owner_id IS NOT NULL AND api_origin_account_id IS NULL AND api_registration_request_id IS NULL)
);

CREATE OR REPLACE FUNCTION public.guard_workspace_organization()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
v_actor uuid;
v_role text;
BEGIN
IF TG_OP = 'UPDATE' THEN
IF NEW.api_origin_account_id IS DISTINCT FROM OLD.api_origin_account_id
 OR NEW.api_registration_request_id IS DISTINCT FROM OLD.api_registration_request_id
 OR (NEW.source='api') IS DISTINCT FROM (OLD.source='api') THEN
 RAISE EXCEPTION 'API registration provenance is immutable' USING ERRCODE='42501';
END IF;
IF OLD.source='api' AND NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
 IF OLD.owner_id IS NOT NULL OR NEW.owner_id IS NULL OR current_user IN ('anon','authenticated','service_role')
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_decision_adoptions r WHERE r.decision_id=OLD.id AND r.account_id=OLD.api_origin_account_id AND r.organization_id=OLD.organization_id AND r.adopted_by=NEW.owner_id)
 THEN RAISE EXCEPTION 'API decision ownership assignment requires a governed adoption workflow' USING ERRCODE='42501'; END IF;
END IF;
IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
RAISE EXCEPTION
'Organization affiliation changes require an authorized transfer workflow'
USING ERRCODE = '42501';
END IF;

RETURN NEW;
END IF;

IF NEW.source='api' THEN
 IF current_user <> 'service_role' OR NEW.owner_id IS NOT NULL OR NEW.organization_id IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.enterprise_accounts a WHERE a.id=NEW.api_origin_account_id AND a.organization_id=NEW.organization_id AND a.status='active') THEN
 RAISE EXCEPTION 'Unauthorized API registration' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END IF;

IF NEW.organization_id IS NULL THEN
RETURN NEW;
END IF;

IF current_user = 'service_role' THEN
v_actor := NEW.owner_id;
ELSE
v_actor := auth.uid();
END IF;

IF v_actor IS NULL
OR NEW.owner_id IS DISTINCT FROM v_actor THEN
RAISE EXCEPTION 'Unauthorized organization registration'
USING ERRCODE = '42501';
END IF;

v_role := public.get_organization_role(
NEW.organization_id,
v_actor
);

IF v_role IS NULL
OR v_role NOT IN ('owner', 'admin', 'member') THEN
RAISE EXCEPTION 'Organization membership is required'
USING ERRCODE = '42501';
END IF;

RETURN NEW;
END;
$function$
;

-- Native membership role helpers preserve their caller isolation while requiring
-- current organization/commercial access for API-origin workspaces.
CREATE OR REPLACE FUNCTION public.get_workspace_role(p_workspace_id uuid,p_user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET row_security=off AS $$
DECLARE v_caller uuid:=auth.uid(); v_role text;
BEGIN
 IF v_caller IS NOT NULL AND p_user_id IS DISTINCT FROM v_caller AND NOT EXISTS(
 SELECT 1 FROM public.workspace_members WHERE workspace_id=p_workspace_id AND user_id=v_caller) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.workspaces WHERE id=p_workspace_id AND source='api') AND
 (NOT public.enterprise_api_adoption_user_eligible(p_workspace_id,p_user_id,false)
 OR (v_caller IS NOT NULL AND NOT public.enterprise_api_adoption_user_eligible(p_workspace_id,v_caller,false)))
 THEN RETURN NULL; END IF;
 SELECT role INTO v_role FROM public.workspace_members WHERE workspace_id=p_workspace_id AND user_id=p_user_id;
 RETURN v_role;
END $$;
CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id uuid,p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET row_security=off AS $$
BEGIN
 IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN RETURN false; END IF;
 RETURN public.get_workspace_role(p_workspace_id,p_user_id) IS NOT NULL;
END $$;
CREATE OR REPLACE FUNCTION public.is_workspace_admin_or_owner(p_workspace_id uuid,p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET row_security=off AS $$
BEGIN
 IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN RETURN false; END IF;
 RETURN coalesce(public.get_workspace_role(p_workspace_id,p_user_id) IN ('admin','owner'),false);
END $$;

REVOKE ALL ON FUNCTION public.get_workspace_role(uuid,uuid),public.is_workspace_member(uuid,uuid),public.is_workspace_admin_or_owner(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_workspace_role(uuid,uuid),public.is_workspace_member(uuid,uuid),public.is_workspace_admin_or_owner(uuid,uuid) TO authenticated,service_role;

-- Scope native decision artifact reads and writes to the same current app access.
DO $rls$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['decision_lifecycles','decision_approval_requests','decision_multi_approvals','decision_versions','decision_owner_signoffs','decision_events','decision_claims','decision_outcome_metrics','decision_outcome_measurements','decision_outcome_reviews','decision_outcome_plans'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('CREATE POLICY enterprise_api_active_org_access ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(enterprise_governance_private.enterprise_api_native_workspace_access(workspace_id)) WITH CHECK(enterprise_governance_private.enterprise_api_native_workspace_access(workspace_id))',tbl);
 END LOOP;
END $rls$;

-- Existing membership RPCs cannot attach an external account to a canonical
-- API record until it is adopted and the invitee is a current org member.
CREATE FUNCTION public.enterprise_api_guard_adopted_membership()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w public.workspaces%ROWTYPE;
BEGIN
 SELECT * INTO w FROM public.workspaces WHERE id=NEW.workspace_id;
 IF w.source='api' THEN
  IF w.owner_id IS NULL OR NOT public.enterprise_api_adoption_user_eligible(w.id,NEW.user_id,false)
  OR (NEW.role='owner') IS DISTINCT FROM (NEW.user_id=w.owner_id)
  THEN RAISE EXCEPTION 'API decision members require current organization access and adopted ownership' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_guard_adopted_membership() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER enterprise_api_guard_adopted_membership BEFORE INSERT OR UPDATE ON public.workspace_members
 FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_guard_adopted_membership();
-- Custody/reviewer membership changes invalidate previously captured agent inputs.
CREATE TRIGGER enterprise_api_input_revision_row AFTER INSERT OR UPDATE OR DELETE ON public.workspace_members FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_advance_input_revision('decision','workspace_id');
CREATE TRIGGER enterprise_api_input_revision_truncate AFTER TRUNCATE ON public.workspace_members FOR EACH STATEMENT EXECUTE FUNCTION public.enterprise_api_advance_input_revision();

-- Native approval routines can operate on adopted drafts. This additional
-- trigger is a fail-closed gate, not a replacement for their native checks.
CREATE FUNCTION public.enterprise_api_guard_native_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.workspaces%ROWTYPE; actor uuid:=auth.uid();
BEGIN
 SELECT * INTO w FROM public.workspaces WHERE id=NEW.workspace_id;
 IF w.source IS DISTINCT FROM 'api' THEN RETURN NEW; END IF;
 IF current_user IN ('anon','authenticated') THEN RAISE EXCEPTION 'Use the native approval RPC' USING ERRCODE='42501'; END IF;
 -- API registration and native material invalidation may produce a draft, but
 -- these server-side operations can never create an approval/version binding.
 IF actor IS NULL THEN
  IF NEW.status='draft' AND (TG_OP='INSERT' AND NEW.current_version_id IS NULL AND coalesce(NEW.approval_cycle,0)=0
  OR TG_OP='UPDATE' AND NEW.current_version_id IS NOT DISTINCT FROM OLD.current_version_id AND NEW.approval_cycle IS NOT DISTINCT FROM OLD.approval_cycle)
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Native approval requires a human session' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='draft' AND NEW.current_version_id IS NOT DISTINCT FROM OLD.current_version_id AND NEW.approval_cycle IS NOT DISTINCT FROM OLD.approval_cycle
 AND public.enterprise_api_adoption_user_eligible(w.id,actor,false)
 AND EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=w.id AND user_id=actor)
 THEN RETURN NEW; END IF;
 IF w.owner_id IS NULL OR NOT public.enterprise_api_adoption_user_eligible(w.id,actor,false)
 OR NOT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=w.id AND user_id=actor AND role IN ('owner','admin'))
 THEN RAISE EXCEPTION 'Native approval requires current adopted workspace authority' USING ERRCODE='42501'; END IF;
 IF NEW.status='approved' AND (EXISTS(SELECT 1 FROM public.decision_approval_requests q WHERE q.workspace_id=w.id AND q.approval_cycle=NEW.approval_cycle AND q.outcome='approved'
 AND (NOT public.enterprise_api_adoption_user_eligible(w.id,q.approver_user_id,false) OR NOT EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=w.id AND m.user_id=q.approver_user_id AND m.role IN ('owner','admin'))))
 OR EXISTS(SELECT 1 FROM public.decision_multi_approvals q WHERE q.workspace_id=w.id AND q.approval_cycle=NEW.approval_cycle AND q.outcome='approved'
 AND (NOT public.enterprise_api_adoption_user_eligible(w.id,q.approver_user_id,false) OR NOT EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=w.id AND m.user_id=q.approver_user_id AND m.role IN ('owner','admin')))))
 THEN RAISE EXCEPTION 'A recorded approver no longer holds current workspace authority' USING ERRCODE='42501'; END IF;
 IF NEW.status='approved' AND NOT EXISTS(SELECT 1 FROM public.decision_versions v WHERE v.workspace_id=w.id AND v.id=NEW.current_version_id
 AND v.content_hash=NEW.bound_content_hash AND v.content_hash=encode(sha256(convert_to(v.content::text,'UTF8')),'hex')
 AND v.content_hash=public.decision_material_hash(w.id))
 THEN RAISE EXCEPTION 'Approval must bind the current immutable decision version' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_guard_native_lifecycle() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER enterprise_api_guard_native_lifecycle BEFORE INSERT OR UPDATE ON public.decision_lifecycles
 FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_guard_native_lifecycle();

CREATE FUNCTION public.enterprise_api_guard_native_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.workspaces%ROWTYPE; actor uuid:=auth.uid();
BEGIN
 SELECT * INTO w FROM public.workspaces WHERE id=NEW.workspace_id;
 IF w.source IS DISTINCT FROM 'api' THEN RETURN NEW; END IF;
 IF current_user IN ('anon','authenticated') THEN RAISE EXCEPTION 'Use the native approval RPC' USING ERRCODE='42501'; END IF;
 -- System invalidations may supersede/withdraw pending approvals; not approve.
 IF TG_OP='UPDATE' AND OLD.outcome='pending' AND
 ((actor IS NULL AND NEW.outcome IN ('superseded','withdrawn'))
 OR (NEW.outcome='superseded' AND public.enterprise_api_adoption_user_eligible(w.id,actor,false)
 AND EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=w.id AND user_id=actor)))
 THEN RETURN NEW; END IF;
 IF w.owner_id IS NULL OR actor IS NULL OR NOT public.enterprise_api_adoption_user_eligible(w.id,actor,false)
 OR NOT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=w.id AND user_id=actor AND role IN ('owner','admin'))
 THEN RAISE EXCEPTION 'Native approval requires current adopted workspace authority' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' AND (NEW.approver_user_id=actor OR NOT public.enterprise_api_adoption_user_eligible(w.id,NEW.approver_user_id,false)
 OR NOT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=w.id AND user_id=NEW.approver_user_id AND role IN ('owner','admin')))
 THEN RAISE EXCEPTION 'Native approval requires an eligible independent approver' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_guard_native_approval() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER enterprise_api_guard_native_approval BEFORE INSERT OR UPDATE ON public.decision_approval_requests FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_guard_native_approval();
CREATE TRIGGER enterprise_api_guard_native_multi_approval BEFORE INSERT OR UPDATE ON public.decision_multi_approvals FOR EACH ROW EXECUTE FUNCTION public.enterprise_api_guard_native_approval();

-- The admin inbox contains only eligible unowned drafts. The user must have
-- a non-anonymous active app session; API credentials never invoke these RPCs.
CREATE FUNCTION public.enterprise_api_list_adoptable_decisions(p_organization uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=public.enterprise_api_adoption_session_user(); result jsonb;
BEGIN
 IF actor IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_adoption_release WHERE singleton AND enabled) THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.decision_id),'[]') INTO result
 FROM (SELECT w.id decision_id,w.name title,w.description,w.organization_id,w.created_at
 FROM public.workspaces w JOIN public.decision_lifecycles l ON l.workspace_id=w.id
 WHERE w.source='api' AND w.owner_id IS NULL AND l.status='draft' AND l.current_version_id IS NULL AND coalesce(l.approval_cycle,0)=0
 AND (p_organization IS NULL OR w.organization_id=p_organization) AND public.enterprise_api_adoption_user_eligible(w.id,actor,true)
 ORDER BY w.created_at DESC,w.id LIMIT 51) q;
 RETURN jsonb_build_object('status','ok','decisions',CASE WHEN jsonb_array_length(result)>50 THEN result-50 ELSE result END,'truncated',jsonb_array_length(result)>50);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_list_adoptable_decisions(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_list_adoptable_decisions(uuid) TO authenticated;

CREATE FUNCTION public.enterprise_api_adopt_decision(p_decision uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=public.enterprise_api_adoption_session_user(); w public.workspaces%ROWTYPE; l public.decision_lifecycles%ROWTYPE;
BEGIN
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM auth.sessions ss JOIN auth.users u ON u.id=ss.user_id
 WHERE ss.id=(auth.jwt()->>'session_id')::uuid AND ss.user_id=actor FOR SHARE OF ss,u;
 IF NOT FOUND OR public.enterprise_api_adoption_session_user() IS DISTINCT FROM actor THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_adoption_release WHERE singleton AND enabled FOR SHARE) THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 IF p_decision IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT * INTO w FROM public.workspaces WHERE id=p_decision AND source='api' AND NOT is_public AND NOT is_encrypted FOR UPDATE;
 IF NOT FOUND OR NOT public.enterprise_api_adoption_user_eligible(w.id,actor,true) THEN RETURN NULL; END IF;
 -- Lock current organization/account/contract/entitlement records, then recheck.
 PERFORM 1 FROM public.organization_members WHERE organization_id=w.organization_id AND user_id=actor AND role IN ('owner','admin') FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.enterprise_accounts WHERE id=w.api_origin_account_id AND organization_id=w.organization_id FOR SHARE;
 PERFORM 1 FROM public.enterprise_api_entitlements en JOIN public.enterprise_api_products p ON p.code=en.product_code
 JOIN public.enterprise_contracts c ON c.id=en.contract_id AND c.account_id=en.account_id
 JOIN public.enterprise_licences ll ON ll.account_id=en.account_id AND ll.contract_id=c.id AND ll.organization_id=w.organization_id
 WHERE en.account_id=w.api_origin_account_id AND en.product_code='decision_ledger' FOR SHARE OF en,p,c,ll;
 IF NOT public.enterprise_api_adoption_user_eligible(w.id,actor,true) THEN RETURN NULL; END IF;
 IF w.owner_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.enterprise_api_decision_adoptions WHERE decision_id=w.id) THEN RETURN jsonb_build_object('status','already_adopted'); END IF;
 SELECT * INTO l FROM public.decision_lifecycles WHERE workspace_id=w.id FOR UPDATE;
 IF NOT FOUND OR l.status IS DISTINCT FROM 'draft' OR l.current_version_id IS NOT NULL OR coalesce(l.approval_cycle,0)<>0
 OR EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=w.id)
 OR EXISTS(SELECT 1 FROM public.decision_versions WHERE workspace_id=w.id)
 THEN RETURN jsonb_build_object('status','not_adoptable'); END IF;
 INSERT INTO public.enterprise_api_decision_adoptions(decision_id,account_id,organization_id,adopted_by,reason)
 VALUES(w.id,w.api_origin_account_id,w.organization_id,actor,btrim(p_reason));
 UPDATE public.workspaces SET owner_id=actor WHERE id=w.id;
 INSERT INTO public.workspace_members(workspace_id,user_id,role) VALUES(w.id,actor,'owner');
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(w.id,'team_note','user',actor::text,jsonb_build_object('action','api_decision_adopted','account_id',w.api_origin_account_id,'reason',btrim(p_reason),'authorization_status','not_evaluated','execution_allowed',false));
 RETURN jsonb_build_object('status','adopted','decision_id',w.id,'lifecycle_status','draft','authorization_status','not_evaluated','execution_allowed',false);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_adopt_decision(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_adopt_decision(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.enterprise_api_get_decision(p_digest text,p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_account uuid; v_org uuid; r jsonb; v_result jsonb;
BEGIN
 IF current_user <> 'service_role' OR p_decision IS NULL THEN RETURN NULL; END IF;
 SELECT a.account_id,e.organization_id INTO v_account,v_org FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id WHERE e.organization_id IS NOT NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'decision_ledger',gen_random_uuid());
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM v_account THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 SELECT jsonb_build_object('status','ok','decision_id',w.id,'title',w.name,'description',w.description,'category',w.decision_category,'decision_status',w.decision_status,'source',w.source,'source_system',w.decision_source_system,'external_reference',w.decision_external_reference,'owner_kind',CASE WHEN w.source='api' THEN 'organization' ELSE 'human' END,'app_handoff_status',CASE WHEN w.source<>'api' THEN 'not_applicable' WHEN w.owner_id IS NULL THEN 'unassigned' ELSE 'adopted' END,'lifecycle_status',l.status,'created_at',w.created_at)
 INTO v_result FROM public.workspaces w LEFT JOIN public.decision_lifecycles l ON l.workspace_id=w.id WHERE w.id=p_decision AND w.organization_id=v_org AND NOT coalesce(w.is_encrypted,true);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_get_decision(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_get_decision(text,uuid) TO service_role;

COMMIT;
