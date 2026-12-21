#!/usr/bin/env python3
"""Verify custom Auth/Storage definitions in an empty synthetic platform fixture."""
import argparse, importlib.util, json, pathlib, re, sys, subprocess
ROOT=pathlib.Path(__file__).resolve().parents[1]
def module(name, filename):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/filename)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
security=module('security','frankfurt-baseline-security.py')
routines=module('routines','frankfurt-baseline-routines.py')
base=security.base
GUARD="""DO $guard$
BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public') <> 306
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') <> 315
 OR EXISTS(SELECT 1 FROM auth.users)
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='storage')
 THEN RAISE EXCEPTION 'Refusing managed fixture outside disposable baseline'; END IF;
END $guard$;
SET search_path=public,pg_catalog;
SET standard_conforming_strings=on;
ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz;
CREATE SCHEMA storage;
CREATE TABLE storage.objects(bucket_id text,name text);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA storage FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA storage FROM PUBLIC,anon,authenticated,service_role;
-- Fixture signature only; not a reproduction of managed platform internals.
CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$SELECT (string_to_array($1,'/'))[1:greatest(cardinality(string_to_array($1,'/'))-1,0)]$$;
REVOKE ALL ON FUNCTION storage.foldername(text) FROM PUBLIC,anon,authenticated,service_role;
"""
def load():
    policies, triggers, buckets=[json.loads((base/(n+'-review.json')).read_text()) for n in ('storage','managed','buckets')]
    if len(policies)!=14 or len({p['policyname'] for p in policies})!=14 or len(triggers)!=13 or len(buckets)!=5:
        raise ValueError('Managed inventory count mismatch')
    return policies,triggers,buckets
def ddl(policies,triggers,buckets):
    safe={r['name'] for r in routines.load() if not r['held']}
    out=[GUARD]
    known={'avatars','decision-evidence','decision-outcome-evidence','marketplace-files','post-attachments'}
    if {b['id'] for b in buckets}!=known:raise ValueError('Unreviewed bucket name')
    for b in buckets:
        if b['name']!=b['id'] or b['public']!=(b['id']=='avatars') or b['file_size_limit'] not in (5242880,10485760) or not b['allowed_mime_types']:
            raise ValueError('Unexpected bucket configuration')
        if any(not re.fullmatch(r'[a-z0-9.+-]+/[a-z0-9.+-]+',m) for m in b['allowed_mime_types']):raise ValueError('Unexpected MIME type')
        vals=','.join("'"+m+"'" for m in b['allowed_mime_types'])
        out.append(f"INSERT INTO storage.buckets VALUES ('{b['id']}','{b['name']}',{str(b['public']).lower()},{b['file_size_limit']},ARRAY[{vals}]);")
    allowed=security.POLICY_CALLS|{'storage.foldername','is_workspace_member','is_workspace_admin_or_owner','when','then','else'}
    for p in policies:
        if p['schemaname']!='storage' or p['tablename']!='objects' or p['cmd'] not in security.COMMANDS or p['permissive']!='PERMISSIVE' or p['roles'] not in ('{public}','{authenticated}'):
            raise ValueError('Unreviewed policy metadata')
        role=p['roles'][1:-1]
        s=f"CREATE POLICY {security.policy_name(p['policyname'])} ON storage.objects AS PERMISSIVE FOR {p['cmd']} TO {role}"
        if p['qual'] is not None:s+=' USING ('+security.checked(p['qual'],allowed)+')'
        if p['with_check'] is not None:s+=' WITH CHECK ('+security.checked(p['with_check'],allowed)+')'
        out.append(s+';')
    auth=[t for t in triggers if t['schema']=='auth']
    platform=[t for t in triggers if t['schema']=='storage']
    if len(auth)!=2 or len(platform)!=11:raise ValueError('Unexpected trigger ownership')
    expected={
      'on_auth_user_created':'CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user()',
      'on_email_confirmed':'CREATE TRIGGER on_email_confirmed AFTER UPDATE ON auth.users FOR EACH ROW WHEN (((old.email_confirmed_at IS NULL) AND (new.email_confirmed_at IS NOT NULL))) EXECUTE FUNCTION public.handle_email_confirmed()'}
    for t in auth:
        if t['routine'] not in safe or t['routine_schema']!='public' or t['enabled']!='O' or t['arg_count']!=0 or t['table']!='users' or t['definition']!=expected.get(t['name']):
            raise ValueError('Unexpected Auth trigger')
        out.append(t['definition']+';')
    # Storage service triggers are Supabase-owned; never recreate or replace them.
    return '\n'.join(out)+'\n'
def verify(policies,triggers,buckets):
    got=json.loads(routines.query("""SET search_path=public,pg_catalog;
SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.policyname),'[]'::jsonb) FROM
(SELECT schemaname,tablename,policyname,permissive,roles::text,cmd,qual,with_check FROM pg_policies WHERE schemaname='storage') x;"""))
    if got!=sorted(policies,key=lambda p:p['policyname']):raise ValueError('Storage policy parity mismatch')
    got=json.loads(routines.query("""SET search_path=pg_catalog;
SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.name),'[]'::jsonb) FROM
(SELECT n.nspname AS schema,c.relname AS "table",t.tgname AS name,pn.nspname AS routine_schema,p.proname AS routine,t.tgenabled AS enabled,t.tgnargs AS arg_count,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace WHERE n.nspname='auth' AND NOT t.tgisinternal) x;"""))
    if got!=sorted([t for t in triggers if t['schema']=='auth'],key=lambda t:t['name']):raise ValueError('Auth trigger parity mismatch')
    got=json.loads(routines.query("SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM storage.buckets b;"))
    if got!=sorted(buckets,key=lambda b:b['id']):raise ValueError('Bucket metadata parity mismatch')
    if routines.query("SELECT count(*) FROM storage.objects;")!='0' or routines.query("SELECT count(*) FROM auth.users;")!='0':
        raise ValueError('Unexpected test data')
    if routines.query("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='storage' AND c.relkind='r' AND (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE'));")!='0':
        raise ValueError('Unexpected storage client table grants')
    print('14 Storage policies, five bucket configurations, two custom Auth triggers matched exactly; 11 platform triggers inventoried, not replayed. No files or Auth users.')
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('mode',choices=['sql','verify','summary']);args=p.parse_args()
    data=load();sql=ddl(*data)
    if args.mode=='sql':print(sql,end='')
    elif args.mode=='verify':verify(*data)
    else:print('14 Storage policies, 5 bucket configs, 2 custom Auth triggers, 11 platform triggers inventoried')
if __name__=='__main__':
    try:main()
    except (ValueError,subprocess.CalledProcessError) as e:
        print(e,file=sys.stderr);sys.exit(1)
