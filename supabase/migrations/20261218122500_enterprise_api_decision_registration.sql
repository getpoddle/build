-- API-only canonical registration. Existing human-owned records remain unchanged.
ALTER TABLE public.workspaces
 ADD COLUMN api_origin_account_id uuid REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT,
 ADD COLUMN api_registration_request_id uuid,
 ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.workspaces DROP CONSTRAINT workspaces_source_check;
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_source_check CHECK(source IN ('app','slack','api'));
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_api_principal_check CHECK (
 (source='api' AND owner_id IS NULL AND organization_id IS NOT NULL AND api_origin_account_id IS NOT NULL AND api_registration_request_id IS NOT NULL AND NOT is_public AND NOT is_encrypted)
 OR (source<>'api' AND owner_id IS NOT NULL AND api_origin_account_id IS NULL AND api_registration_request_id IS NULL)
);
CREATE UNIQUE INDEX workspaces_api_registration_request_idx ON public.workspaces(api_origin_account_id,api_registration_request_id) WHERE source='api';
ALTER TABLE public.workspace_creation_log ADD COLUMN api_origin_account_id uuid REFERENCES public.enterprise_accounts(id) ON DELETE RESTRICT, ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.workspace_creation_log ADD CONSTRAINT workspace_creation_log_principal_check CHECK ((owner_id IS NOT NULL AND api_origin_account_id IS NULL) OR (owner_id IS NULL AND api_origin_account_id IS NOT NULL));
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
 RAISE EXCEPTION 'API decision ownership assignment requires a governed adoption workflow' USING ERRCODE='42501';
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
CREATE OR REPLACE FUNCTION public.log_workspace_creation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
INSERT INTO workspace_creation_log(workspace_id, owner_id, workspace_name, created_at, api_origin_account_id)
VALUES (NEW.id, NEW.owner_id, NEW.name, NEW.created_at, NEW.api_origin_account_id);
RETURN NEW;
END;
$function$
;

-- Return a canonical, advisory record, not an approval or a user identity.
CREATE FUNCTION public.enterprise_api_register_decision(p_digest text,p_request uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_account uuid; v_key uuid; v_org uuid; v_decision uuid; v_slot jsonb; r jsonb;
BEGIN
 IF current_user <> 'service_role' OR p_request IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object'
 OR (p_input-'title'-'description'-'category'-'source_system'-'external_reference')<>'{}'::jsonb
 OR jsonb_typeof(p_input->'title') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'title')) NOT BETWEEN 1 AND 200
 OR jsonb_typeof(p_input->'description') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'description')) NOT BETWEEN 1 AND 12000
 OR (p_input?'category' AND (jsonb_typeof(p_input->'category') IS DISTINCT FROM 'string' OR p_input->>'category' NOT IN ('strategic','operational','people','financial','product','other')))
 OR (p_input?'source_system' AND (jsonb_typeof(p_input->'source_system') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'source_system')) NOT BETWEEN 1 AND 200))
 OR (p_input?'external_reference' AND (jsonb_typeof(p_input->'external_reference') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'external_reference')) NOT BETWEEN 1 AND 500))
 THEN RETURN jsonb_build_object('status','invalid_input'); END IF;
 SELECT a.account_id,a.key_id,e.organization_id INTO v_account,v_key,v_org FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id WHERE e.organization_id IS NOT NULL FOR SHARE OF e;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ent_ws_'||v_org::text));
 IF EXISTS(SELECT 1 FROM public.enterprise_api_requests WHERE account_id=v_account AND product_code='decision_ledger' AND request_id=p_request) THEN RETURN jsonb_build_object('status','duplicate'); END IF;
 v_slot:=public.enterprise_check_workspace_slot(v_org);
 IF v_slot->>'allowed' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('status','capacity_unavailable'); END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'decision_ledger',p_request);
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM v_account OR (r->>'key_id')::uuid IS DISTINCT FROM v_key THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 INSERT INTO public.workspaces(name,description,decision_category,source,owner_id,organization_id,api_origin_account_id,api_registration_request_id,workspace_type,is_encrypted,is_public,plan,subscription_status,decision_origin,decision_source_system,decision_external_reference)
 VALUES(btrim(p_input->>'title'),btrim(p_input->>'description'),coalesce(p_input->>'category','other'),'api',NULL,v_org,v_account,p_request,'private',false,false,'enterprise','active','other',nullif(btrim(p_input->>'source_system'),''),nullif(btrim(p_input->>'external_reference'),''))
 RETURNING id INTO v_decision;
 INSERT INTO public.decision_lifecycles(workspace_id,status) VALUES(v_decision,'draft');
 INSERT INTO public.decision_events(workspace_id,event_type,actor_type,actor_id,payload)
 VALUES(v_decision,'decision_created','system','enterprise_api',jsonb_build_object('source','enterprise_api','account_id',v_account,'credential_id',v_key,'request_id',p_request,'organization_id',v_org,'question',btrim(p_input->>'title'),'description',btrim(p_input->>'description'),'attribution','organization_credential','authorization_status','not_evaluated'));
 RETURN jsonb_build_object('status','created','decision_id',v_decision,'decision_status','exploring','lifecycle_status','draft','authorization_status','not_evaluated');
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_register_decision(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_register_decision(text,uuid,jsonb) TO service_role;

CREATE FUNCTION public.enterprise_api_get_decision(p_digest text,p_decision uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_account uuid; v_org uuid; r jsonb; v_result jsonb;
BEGIN
 IF current_user <> 'service_role' OR p_decision IS NULL THEN RETURN NULL; END IF;
 SELECT a.account_id,e.organization_id INTO v_account,v_org FROM public.enterprise_api_authorize(p_digest,'decision_ledger') a JOIN public.enterprise_accounts e ON e.id=a.account_id WHERE e.organization_id IS NOT NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 r:=public.enterprise_api_reserve_request(p_digest,'decision_ledger',gen_random_uuid());
 IF r->>'status' IS DISTINCT FROM 'accepted' THEN RETURN r; END IF;
 IF (r->>'account_id')::uuid IS DISTINCT FROM v_account THEN RAISE EXCEPTION 'Authorization changed'; END IF;
 SELECT jsonb_build_object('status','ok','decision_id',w.id,'title',w.name,'description',w.description,'category',w.decision_category,'decision_status',w.decision_status,'source',w.source,'source_system',w.decision_source_system,'external_reference',w.decision_external_reference,'owner_kind',CASE WHEN w.source='api' THEN 'organization' ELSE 'human' END,'lifecycle_status',l.status,'created_at',w.created_at)
 INTO v_result FROM public.workspaces w LEFT JOIN public.decision_lifecycles l ON l.workspace_id=w.id WHERE w.id=p_decision AND w.organization_id=v_org AND NOT coalesce(w.is_encrypted,true);
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_get_decision(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enterprise_api_get_decision(text,uuid) TO service_role;
