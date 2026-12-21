#!/usr/bin/env python3
"""Replay and compare screened policy/view definitions in empty local CI only."""
import argparse, importlib.util, json, pathlib, re, subprocess, sys
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('baseline',root/'scripts/frankfurt-baseline.py')
baseline=importlib.util.module_from_spec(spec);spec.loader.exec_module(baseline)
base=baseline.BASE
ROLES={'anon','authenticated','public','service_role'}
COMMANDS={'ALL','SELECT','INSERT','UPDATE','DELETE'}
POLICY_CALLS={'and','any','auth.uid','exists','from','in','now','on','or','where'}
VIEW_CALLS={'auth.uid','and','on','from','where','or','select'}
GUARD="""DO $guard$
BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
 OR (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 159
 OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public')
 OR EXISTS (SELECT 1 FROM pg_views WHERE schemaname='public')
 THEN RAISE EXCEPTION 'Refusing security replay: exact isolated relational prerequisite required'; END IF;
END $guard$;
SET search_path=public,pg_catalog;
SET standard_conforming_strings=on;
"""

def policy_name(x):
    if not isinstance(x,str) or not x or len(x.encode())>63 or any(ord(c)<32 for c in x):
        raise ValueError('Unsafe policy identifier')
    return '"'+x.replace('"','""')+'"'

def checked(value, allowed, is_view=False):
    if not isinstance(value,str): raise ValueError('Expected expression')
    if is_view:
        value=value.strip().removesuffix(';')
        if not value.lstrip().upper().startswith('SELECT '):
            raise ValueError('Expected read-only view')
    masked=re.sub(r"'(?:[^']|'')*'","''",value)
    if re.search(r';|--|/\*|\*/|\\|\$',masked) or "'" in masked.replace("''",""):
        raise ValueError('Unexpected statement separator or syntax')
    if re.search(r'\b(?:COPY|CALL|DO|EXECUTE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|INSERT|UPDATE|DELETE|CREATE|INTO)\b',masked,re.I):
        raise ValueError('Unexpected executable statement keyword')
    if re.search(r'https?://|postgres(?:ql)?://|sk_live_|eyJ[A-Za-z0-9_-]+\.|\bBearer\s|[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',value,re.I):
        raise ValueError('Unreviewed sensitive or external expression')
    bad=baseline.calls(masked)-allowed
    if bad: raise ValueError(f'Unreviewed function call: {bad}')
    return value

def load():
    policies=[]
    for p in sorted(base.glob('policies-*.json')): policies.extend(json.loads(p.read_text()))
    views=json.loads((base/'views.json').read_text())
    if len({(p['table_name'],p['name']) for p in policies})!=len(policies):
        raise ValueError('Duplicate policy')
    if {v['name'] for v in views}!={'stripe_user_orders','stripe_user_subscriptions'}:
        raise ValueError('Unexpected view inventory')
    return policies,views

def sql(policies,views):
    tables={t['name'] for t in baseline.load()[0]}
    out=[GUARD]
    for v in views:
        if v['options']!=['security_invoker=true']: raise ValueError('Unsafe view options')
        table='public.'+baseline.ident(v['name'])
        out.append(f'CREATE VIEW {table} WITH (security_invoker=true) AS '+checked(v['definition'],VIEW_CALLS,True)+';')
        out.append(f'REVOKE ALL ON TABLE {table} FROM PUBLIC;')
    for p in policies:
        if p['table_name'] not in tables or p['cmd'] not in COMMANDS or p['permissive'] not in ('PERMISSIVE','RESTRICTIVE') or not p['roles'] or set(p['roles'])-ROLES:
            raise ValueError('Unsupported policy metadata')
        roles=', '.join('PUBLIC' if r=='public' else baseline.ident(r) for r in p['roles'])
        ddl=f'CREATE POLICY {policy_name(p["name"])} ON public.{baseline.ident(p["table_name"])} AS {p["permissive"]} FOR {p["cmd"]} TO {roles}'
        if p['qual'] is not None: ddl+=' USING ('+checked(p['qual'],POLICY_CALLS)+')'
        if p['with_check'] is not None: ddl+=' WITH CHECK ('+checked(p['with_check'],POLICY_CALLS)+')'
        out.append(ddl+';')
    return '\n'.join(out)+'\n'

def query(filename):
    q=(base/filename).read_text().strip().removesuffix(';')
    wrapped=f"SET search_path=public,pg_catalog; SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM ({q}) x;"
    p=subprocess.run(['psql','-X','-qAt','-h','127.0.0.1','-U','postgres','-d',baseline.DB,'-v','ON_ERROR_STOP=1','-c',wrapped],capture_output=True,text=True,check=True)
    return json.loads(p.stdout)

def verify(policies,views):
    for kind,filename,expected in [('policy','public-policy-export.sql',policies),('view','view-export.sql',views)]:
        got=query(filename)
        if baseline.canonical(got)!=baseline.canonical(expected):
            a,b=set(baseline.canonical(expected)),set(baseline.canonical(got))
            raise ValueError(f'{kind} parity mismatch: expected {len(expected)}, found {len(got)}; first missing {sorted(a-b)[:1]}; first unexpected {sorted(b-a)[:1]}')
        print(f'{kind} parity: {len(expected)} exact')
    # No production table grants were restored; the synthetic roles remain
    # unprivileged irrespective of the recorded policy definitions.
    p=subprocess.run(['psql','-X','-qAt','-h','127.0.0.1','-U','postgres','-d',baseline.DB,'-v','ON_ERROR_STOP=1','-c',
        "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','v') AND (has_table_privilege('anon',c.oid,'SELECT') OR has_table_privilege('authenticated',c.oid,'SELECT') OR has_table_privilege('service_role',c.oid,'SELECT'))"],capture_output=True,text=True,check=True)
    if p.stdout.strip()!='0': raise ValueError('Unexpected client role grants')
    print('Synthetic roles have no SELECT grants on the reconstructed relations.')

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('mode',choices=['sql','verify','summary']);args=parser.parse_args()
    p,v=load()
    if args.mode=='sql': print(sql(p,v),end='')
    elif args.mode=='verify': verify(p,v)
    else:
        sql(p,v)
        print(f'Review-only: {len(p)} policies, {len(v)} invoker views')
if __name__=='__main__':
    try: main()
    except (ValueError,subprocess.CalledProcessError) as e:
        print(e,file=sys.stderr);sys.exit(1)
