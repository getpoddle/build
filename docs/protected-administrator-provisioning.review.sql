-- Review only. Execute only on approved destination after identity verification.
BEGIN;
DO $$
DECLARE v_email text; v_uid uuid;
BEGIN
 FOREACH v_email IN ARRAY ARRAY['oludotunakinbobola@gmail.com','olu@poddleme.com'] LOOP
 SELECT id INTO STRICT v_uid FROM auth.users WHERE lower(email)=v_email AND email_confirmed_at IS NOT NULL;
 IF EXISTS(SELECT 1 FROM public.admins WHERE lower(email)=v_email AND id<>v_uid) THEN RAISE EXCEPTION 'Conflicting administrator identity'; END IF;
 IF EXISTS(SELECT 1 FROM public.admins WHERE id=v_uid AND lower(email)<>v_email) THEN RAISE EXCEPTION 'Conflicting administrator email'; END IF;
 INSERT INTO public.admins(id,email) VALUES(v_uid,v_email) ON CONFLICT(id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.admins WHERE id=v_uid AND lower(email)=v_email) THEN RAISE EXCEPTION 'Administrator provisioning failed'; END IF;
 END LOOP;
END $$;
-- Default to rollback until explicit production approval.
ROLLBACK;
