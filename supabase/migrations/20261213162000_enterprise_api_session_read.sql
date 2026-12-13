BEGIN;
CREATE FUNCTION public.enterprise_api_read_session(p_digest text,p_product text,p_session uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_account uuid; v_result jsonb;
BEGIN
 IF p_product NOT IN ('war_room','war_room_synthesis') OR p_session IS NULL THEN RETURN NULL; END IF;
 SELECT a.account_id INTO v_account FROM public.enterprise_api_authorize(p_digest,p_product) a;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_product='war_room' THEN
 SELECT jsonb_build_object('session_id',id,'status',status,'result',result,'created_at',created_at,'completed_at',completed_at)
 INTO v_result FROM public.enterprise_api_war_room_sessions WHERE account_id=v_account AND id=p_session;
 ELSE
 SELECT jsonb_build_object('session_id',id,'status',status,'result',result,'created_at',created_at,'completed_at',completed_at)
 INTO v_result FROM public.enterprise_api_synthesis_sessions WHERE account_id=v_account AND id=p_session;
 END IF;
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_read_session(text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_read_session(text,text,uuid) TO service_role;
COMMIT;
