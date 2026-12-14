CREATE OR REPLACE FUNCTION public.enterprise_commercial_audit_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_row jsonb; v_account_id uuid; v_entity_type text;
BEGIN
IF TG_OP = 'DELETE' THEN v_row := to_jsonb(OLD); ELSE v_row := to_jsonb(NEW); END IF;
v_entity_type := CASE TG_TABLE_NAME WHEN 'enterprise_accounts' THEN 'account' WHEN 'enterprise_contracts' THEN 'contract' WHEN 'enterprise_licences' THEN 'licence' ELSE TG_TABLE_NAME END;
v_account_id := (CASE WHEN TG_TABLE_NAME = 'enterprise_accounts' THEN v_row->>'id' WHEN TG_TABLE_NAME IN ('enterprise_contracts','enterprise_licences') THEN v_row->>'account_id' ELSE NULL END)::uuid;
INSERT INTO public.enterprise_commercial_audit(entity_type,entity_id,account_id,admin_id,action,details)
VALUES(v_entity_type,(v_row->>'id')::uuid,v_account_id,auth.uid(),TG_ARGV[0]||'_'||lower(TG_OP),v_row);
RETURN NULL;
END;
$function$;