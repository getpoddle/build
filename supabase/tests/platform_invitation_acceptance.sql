-- Isolated database only. Supply a verified recipient and a fresh submitted invitation.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('test.invitation_hash', :'invitation_hash',true);
SELECT set_config('request.jwt.claim.sub', :'recipient_id',true);
DO $test$
DECLARE i public.platform_invitations%ROWTYPE; r jsonb; replay jsonb;
BEGIN
 SELECT * INTO STRICT i FROM public.platform_invitations WHERE token_hash=current_setting('test.invitation_hash');
 IF i.accepted_at IS NOT NULL OR i.revoked_at IS NOT NULL OR i.expires_at<=now() OR i.delivery_status<>'submitted' THEN RAISE EXCEPTION 'Invalid fresh fixture'; END IF;
 UPDATE public.platform_invitations SET revoked_at=now() WHERE id=i.id;
 BEGIN
 PERFORM public.accept_platform_invitation(i.token_hash,'Invitation test');
 RAISE EXCEPTION 'TEST: revoked invitation accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Invalid invitation' THEN RAISE; END IF; END;
 UPDATE public.platform_invitations SET revoked_at=NULL,expires_at=now()-interval '1 second' WHERE id=i.id;
 BEGIN
 PERFORM public.accept_platform_invitation(i.token_hash,'Invitation test');
 RAISE EXCEPTION 'TEST: expired invitation accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Invalid invitation' THEN RAISE; END IF; END;
 UPDATE public.platform_invitations SET expires_at=i.expires_at WHERE id=i.id;
 r:=public.accept_platform_invitation(i.token_hash,'Invitation test');
 replay:=public.accept_platform_invitation(i.token_hash,'Invitation test');
 IF r->>'replayed' IS DISTINCT FROM 'false' OR replay->>'replayed' IS DISTINCT FROM 'true' OR r->>'organization_id' IS NULL OR r->>'organization_id' IS DISTINCT FROM replay->>'organization_id' THEN RAISE EXCEPTION 'Acceptance replay failed'; END IF;
 IF (SELECT count(*) FROM public.enterprise_licences WHERE organization_id=(r->>'organization_id')::uuid)<>1 THEN RAISE EXCEPTION 'Duplicate or missing licence'; END IF;
END $test$;
ROLLBACK;
