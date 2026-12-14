-- Isolated database only, after provisioning and installing the guard triggers.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE a record; n integer;
BEGIN
 SELECT count(*) INTO n FROM public.admins a JOIN auth.users u ON u.id=a.id WHERE lower(a.email) IN ('oludotunakinbobola@gmail.com','olu@poddleme.com') AND lower(u.email)=lower(a.email) AND u.email_confirmed_at IS NOT NULL;
 IF n<>2 THEN RAISE EXCEPTION 'Both verified protected administrators required'; END IF;
 FOR a IN SELECT id,email FROM public.admins WHERE lower(email) IN ('oludotunakinbobola@gmail.com','olu@poddleme.com') LOOP
 BEGIN
 DELETE FROM public.admins WHERE id=a.id;
 RAISE EXCEPTION 'TEST: protected deletion succeeded';
 EXCEPTION WHEN raise_exception THEN
 IF SQLERRM <> 'Protected administrator membership' THEN RAISE; END IF;
 END;
 BEGIN
 UPDATE public.admins SET email='guard-test-'||a.id::text||'@example.invalid' WHERE id=a.id;
 RAISE EXCEPTION 'TEST: protected identity update succeeded';
 EXCEPTION WHEN raise_exception THEN
 IF SQLERRM <> 'Protected administrator identity' THEN RAISE; END IF;
 END;
 BEGIN
 INSERT INTO public.user_account_status(user_id,status) VALUES(a.id,'suspended') ON CONFLICT(user_id) DO UPDATE SET status='suspended';
 RAISE EXCEPTION 'TEST: protected suspension succeeded';
 EXCEPTION WHEN raise_exception THEN
 IF SQLERRM <> 'Protected administrator account status' THEN RAISE; END IF;
 END;
 IF NOT EXISTS(SELECT 1 FROM public.admins WHERE id=a.id AND email=a.email) THEN RAISE EXCEPTION 'Protected membership lost'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_account_status WHERE user_id=a.id AND status IS DISTINCT FROM 'active') THEN RAISE EXCEPTION 'Protected account already restricted'; END IF;
 END LOOP;
END $test$;
ROLLBACK;
