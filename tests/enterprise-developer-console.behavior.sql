BEGIN;
DO $$
BEGIN
 IF has_table_privilege('authenticated','public.enterprise_developer_console_accounts','SELECT') OR has_table_privilege('anon','public.enterprise_developer_console_challenges','SELECT') OR has_function_privilege('authenticated','public.enterprise_console_issue_key(text,text,text[])','EXECUTE') OR has_function_privilege('anon','public.enterprise_console_verify(text,text)','EXECUTE') THEN RAISE EXCEPTION 'public console privilege'; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE a uuid; b uuid; org uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); k uuid; r jsonb;
BEGIN
 IF NOT public.enterprise_console_begin('first@example.invalid','Company One',repeat('1',64)) THEN RAISE EXCEPTION 'begin failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.enterprise_accounts) THEN RAISE EXCEPTION 'unverified company created';END IF;
 IF public.enterprise_console_verify(repeat('0',64),repeat('a',64)) IS NOT NULL THEN RAISE EXCEPTION 'wrong token accepted'; END IF;
 IF public.enterprise_console_verify(repeat('1',64),repeat('a',64))->>'status' IS DISTINCT FROM 'verified' THEN RAISE EXCEPTION 'verify failed';END IF;
 IF public.enterprise_console_verify(repeat('1',64),repeat('b',64)) IS NOT NULL THEN RAISE EXCEPTION 'replay accepted';END IF;
 SELECT id INTO a FROM public.enterprise_accounts WHERE primary_contact_email='first@example.invalid';
 IF public.enterprise_console_snapshot(repeat('a',64))->>'company' IS DISTINCT FROM 'Company One' THEN RAISE EXCEPTION 'snapshot failed';END IF;
 IF public.enterprise_console_issue_key(repeat('a',64),repeat('9',64),ARRAY['decision_ledger']) IS NOT NULL THEN RAISE EXCEPTION 'unlicensed issuance';END IF;
 PERFORM public.enterprise_console_begin('second@example.invalid','Company Two',repeat('2',64));
 PERFORM public.enterprise_console_verify(repeat('2',64),repeat('b',64));
 SELECT id INTO b FROM public.enterprise_accounts WHERE primary_contact_email='second@example.invalid';
 IF public.enterprise_console_snapshot(repeat('b',64))->>'company' IS DISTINCT FROM 'Company Two' OR a=b THEN RAISE EXCEPTION 'tenant isolation failed';END IF;
 INSERT INTO public.enterprise_accounts(legal_company_name,primary_contact_email,status) VALUES('Existing','existing@example.invalid','active');
 PERFORM public.enterprise_console_begin('existing@example.invalid','Claim existing',repeat('3',64));
 IF public.enterprise_console_verify(repeat('3',64),repeat('c',64))->>'status' IS DISTINCT FROM 'existing_company_contact' THEN RAISE EXCEPTION 'existing company claimed';END IF;
 PERFORM public.enterprise_console_begin('first@example.invalid',NULL,repeat('4',64));
 IF public.enterprise_console_verify(repeat('4',64),repeat('d',64))->>'status' IS DISTINCT FROM 'verified' THEN RAISE EXCEPTION 'repeat sign-in failed';END IF;
 IF public.enterprise_console_snapshot(repeat('a',64)) IS NOT NULL THEN RAISE EXCEPTION 'session rotation failed';END IF;
 PERFORM public.enterprise_console_begin('first@example.invalid',NULL,repeat('5',64));
 IF public.enterprise_console_begin('first@example.invalid',NULL,repeat('6',64)) THEN RAISE EXCEPTION 'rate limit failed'; END IF;
 UPDATE public.enterprise_developer_console_challenges SET expires_at=now()-interval '1 second' WHERE digest=repeat('5',64);
 IF public.enterprise_console_verify(repeat('5',64),repeat('e',64)) IS NOT NULL THEN RAISE EXCEPTION 'expired challenge accepted';END IF;
 UPDATE public.enterprise_accounts SET status='active',organization_id=org WHERE id=a;
 INSERT INTO public.enterprise_api_products VALUES('decision_ledger','Decision Ledger',true,true),('war_room','War Room',true,true);
 INSERT INTO public.enterprise_contracts VALUES(c,a,'active',current_date-1,current_date+6);
 INSERT INTO public.enterprise_licences VALUES(a,org,c,'active',current_date-1,current_date+5);
 INSERT INTO public.enterprise_api_entitlements VALUES(a,c,'decision_ledger',true,now()-interval '1 day',now()+interval '3 days',100);
 IF public.enterprise_console_issue_key(repeat('d',64),repeat('f',64),ARRAY['war_room']) IS NOT NULL THEN RAISE EXCEPTION 'unlicensed feature';END IF;
 r:=public.enterprise_console_issue_key(repeat('d',64),repeat('f',64),ARRAY['decision_ledger']);
 k:=(r->>'id')::uuid;
 IF k IS NULL OR (r->>'expires_at')::timestamptz>now()+interval '3 days' OR NOT EXISTS(SELECT 1 FROM public.enterprise_api_key_scopes WHERE key_id=k AND account_id=a AND product_code='decision_ledger') THEN RAISE EXCEPTION 'scoped issue failed';END IF;
 IF public.enterprise_console_revoke_key(repeat('b',64),k) OR public.enterprise_console_keys(repeat('b',64)) <> '[]'::jsonb THEN RAISE EXCEPTION 'foreign key access';END IF;
 IF NOT public.enterprise_console_revoke_key(repeat('d',64),k) THEN RAISE EXCEPTION 'revoke failed';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enterprise_api_keys WHERE id=k AND revoked_at IS NOT NULL) THEN RAISE EXCEPTION 'revocation not persisted';END IF;
 UPDATE public.enterprise_licences SET status='suspended' WHERE account_id=a;
 IF public.enterprise_console_issue_key(repeat('d',64),repeat('8',64),ARRAY['decision_ledger']) IS NOT NULL OR public.enterprise_console_snapshot(repeat('d',64))->'products' <> '[]'::jsonb THEN RAISE EXCEPTION 'suspended licence admitted'; END IF;
 IF NOT public.enterprise_console_signout(repeat('d',64)) THEN RAISE EXCEPTION 'signout failed'; END IF;
 IF public.enterprise_console_snapshot(repeat('d',64)) IS NOT NULL THEN RAISE EXCEPTION 'session still active'; END IF;
END $$;
ROLLBACK;
