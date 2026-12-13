BEGIN;
-- Atomically reserve quota and create the session; an insertion failure rolls back the reservation.
CREATE FUNCTION public.enterprise_api_begin_war_room(p_digest text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb; sid uuid;
BEGIN
 r:=public.enterprise_api_reserve_request(p_digest,'war_room',p_request);
 IF r->>'status'<>'accepted' THEN RETURN r; END IF;
 INSERT INTO public.enterprise_api_war_room_sessions(account_id,request_id)
 VALUES((r->>'account_id')::uuid,p_request) RETURNING id INTO sid;
 RETURN r||jsonb_build_object('session_id',sid);
END $$;
REVOKE ALL ON FUNCTION public.enterprise_api_begin_war_room(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.enterprise_api_begin_war_room(text,uuid) TO service_role;
COMMIT;
