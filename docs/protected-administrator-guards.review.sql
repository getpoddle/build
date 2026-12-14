-- Review candidate; apply after verified administrator provisioning.
BEGIN;
CREATE OR REPLACE FUNCTION public.guard_protected_admin_membership()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF lower(OLD.email) IN ('oludotunakinbobola@gmail.com','olu@poddleme.com') THEN
   IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Protected administrator membership'; END IF;
   IF NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email THEN
     RAISE EXCEPTION 'Protected administrator identity';
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_protected_admin_membership() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guard_protected_admin_membership ON public.admins;
CREATE TRIGGER guard_protected_admin_membership BEFORE UPDATE OR DELETE ON public.admins FOR EACH ROW EXECUTE FUNCTION public.guard_protected_admin_membership();
CREATE OR REPLACE FUNCTION public.guard_protected_admin_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.admins a WHERE a.id=NEW.user_id AND lower(a.email) IN ('oludotunakinbobola@gmail.com','olu@poddleme.com'))
 AND NEW.status IS DISTINCT FROM 'active' THEN
   RAISE EXCEPTION 'Protected administrator account status';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_protected_admin_status() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guard_protected_admin_status ON public.user_account_status;
CREATE TRIGGER guard_protected_admin_status BEFORE INSERT OR UPDATE ON public.user_account_status FOR EACH ROW EXECUTE FUNCTION public.guard_protected_admin_status();
ROLLBACK;
