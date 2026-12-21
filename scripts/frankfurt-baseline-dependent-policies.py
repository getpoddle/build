#!/usr/bin/env python3
"""Replay function-dependent policy definitions only in the isolated routine fixture."""
import argparse
import importlib.util
import json
import pathlib
import sys
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[1]
def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT/'scripts'/filename)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m
security = module('security','frankfurt-baseline-security.py')
routines = module('routines','frankfurt-baseline-routines.py')
baseline = security.baseline
GUARD = """DO $guard$
BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
 OR (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 159
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public') <> 225
 OR (SELECT count(*) FROM pg_views WHERE schemaname='public') <> 2
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') <> 313
 THEN RAISE EXCEPTION 'Refusing dependent policy replay: isolated prerequisites required'; END IF;
END $guard$;
SET search_path=public,pg_catalog;
SET standard_conforming_strings=on;
"""

def load():
    rows = json.loads((baseline.BASE/'dependent-policies.json').read_text())
    old,views=security.load()
    if len(rows)!=80 or len({(r['table_name'],r['name']) for r in rows})!=80:
        raise ValueError('Unexpected dependent policy inventory')
    if {(r['table_name'],r['name']) for r in rows}&{(r['table_name'],r['name']) for r in old}:
        raise ValueError('Duplicate policy across layers')
    return rows

def ddl(rows):
    tables={t['name'] for t in baseline.load()[0]}
    safe={r['name'] for r in routines.load() if not r['held']}
    out=[GUARD]
    for p in rows:
        deps=set(p['dependent_functions'])
        if p['held'] or not deps or deps-safe:
            raise ValueError('Unavailable policy routine dependency')
        if p['table_name'] not in tables or p['cmd'] not in security.COMMANDS or p['permissive'] not in ('PERMISSIVE','RESTRICTIVE') or not p['roles'] or set(p['roles'])-security.ROLES:
            raise ValueError('Unsupported policy metadata')
        permitted=security.POLICY_CALLS|deps|{'public.'+x for x in deps}
        roles=', '.join('PUBLIC' if x=='public' else baseline.ident(x) for x in p['roles'])
        s=f'CREATE POLICY {security.policy_name(p["name"])} ON public.{baseline.ident(p["table_name"])} AS {p["permissive"]} FOR {p["cmd"]} TO {roles}'
        if p['qual'] is not None: s+=' USING ('+security.checked(p['qual'],permitted)+')'
        if p['with_check'] is not None: s+=' WITH CHECK ('+security.checked(p['with_check'],permitted)+')'
        out.append(s+';')
    return '\n'.join(out)+'\n'

def verify(rows):
    old,views=security.load()
    expected=old+[{k:v for k,v in p.items() if k not in ('dependent_functions','held')} for p in rows]
    security.verify(expected,views)
    # Confirm PostgreSQL resolved dependencies to actual recovered functions.
    got=json.loads(routines.query("""SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
 SELECT c.relname AS table_name,p.polname AS name,array_agg(DISTINCT f.proname ORDER BY f.proname) dependent_functions
 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
 JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_depend d ON d.classid='pg_policy'::regclass AND d.objid=p.oid AND d.refclassid='pg_proc'::regclass
 JOIN pg_proc f ON f.oid=d.refobjid JOIN pg_namespace fn ON fn.oid=f.pronamespace
 WHERE n.nspname='public' AND fn.nspname='public' GROUP BY c.relname,p.polname) x;"""))
    expected_deps={(r['table_name'],r['name']):sorted(r['dependent_functions']) for r in rows}
    actual_deps={(r['table_name'],r['name']):sorted(r['dependent_functions']) for r in got}
    if expected_deps!=actual_deps:
        raise ValueError('Function dependency parity mismatch')
    routines.verify(routines.load())
    print('Exact public policy dependencies: 80; total public policies 305 of 306 (one withheld).')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['sql','verify','summary'])
    a=parser.parse_args()
    rows=load()
    if a.mode=='sql':print(ddl(rows),end='')
    elif a.mode=='verify':verify(rows)
    else:
        ddl(rows)
        print(f'{len(rows)} public policies depend on recovered routines.')
if __name__=='__main__':
    try:main()
    except (ValueError,subprocess.CalledProcessError) as e:
        print(e,file=sys.stderr)
        sys.exit(1)
