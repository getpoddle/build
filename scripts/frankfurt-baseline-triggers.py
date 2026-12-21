#!/usr/bin/env python3
"""Replay reviewed Frankfurt public trigger DDL in a disposable, empty database."""
import argparse
import importlib.util
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('routines', ROOT/'scripts/frankfurt-baseline-routines.py')
routines = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routines)
BASE = ROOT/'docs/frankfurt-history/baseline'
GUARD = """DO $guard$
DECLARE rec record; populated boolean;
BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
 OR (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 159
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public') <> 306
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') <> 315
 OR EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal)
 THEN RAISE EXCEPTION 'Refusing trigger replay outside empty captured baseline'; END IF;
 FOR rec IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I)',rec.tablename) INTO populated;
   IF populated THEN RAISE EXCEPTION 'Nonempty table %', rec.tablename; END IF;
 END LOOP;
END $guard$;
SET search_path=pg_catalog;
"""
def load():
    rows=json.loads((BASE/'public-triggers.json').read_text())
    if len(rows)!=112 or len({(r['table'],r['name']) for r in rows})!=112:
        raise ValueError('Unexpected public trigger inventory')
    return rows

def ddl(rows):
    safe={r['name'] for r in routines.load() if not r['held']}
    tables={t['name'] for t in json.loads((BASE/'tables-01.json').read_text())}
    for path in BASE.glob('tables-*.json'):
        tables.update(t['name'] for t in json.loads(path.read_text()))
    out=[GUARD]
    for r in rows:
        t,n,f=r['table'],r['name'],r['routine']
        if not all(re.fullmatch(r'[a-z_][a-z0-9_]*',s) for s in (t,n,f)) or t not in tables or r['enabled']!='O':
            raise ValueError('Unsupported trigger identifier/metadata')
        if r['hold_reason']:
            if r['definition'] is not None or r['hold_reason']!='routine withheld' or f in safe:
                raise ValueError('Invalid withheld trigger')
            continue
        d=r['definition']
        if f not in safe or not isinstance(d,str) or re.search(r';|--|/\*|https?://|\b(?:bearer|secret|password|token)\b',d,re.I):
            raise ValueError('Unsafe trigger definition')
        prefix='CREATE CONSTRAINT TRIGGER' if r['is_constraint'] else 'CREATE TRIGGER'
        arg={'enterprise_accounts':'account','enterprise_contracts':'contract','enterprise_licences':'licence'}.get(t)
        if r['arg_count']==1 and f=='enterprise_commercial_audit_write' and arg:
            suffix=f"EXECUTE FUNCTION public.{f}('{arg}')"
        elif r['arg_count']==0:
            suffix=f'EXECUTE FUNCTION public.{f}()'
        else:
            raise ValueError('Unreviewed trigger argument')
        if not d.startswith(f'{prefix} {n} ') or f' ON public.{t} ' not in d or not d.endswith(suffix):
            raise ValueError('Trigger DDL does not match provenance')
        if (' WHEN (' in d)!=r['conditional']:
            raise ValueError('Unexpected trigger condition')
        out.append(d+';')
    if len(out)!=109:
        raise ValueError('Expected exactly 108 screened triggers')
    return '\n'.join(out)+'\n'

def verify(rows):
    actual=json.loads(routines.query("""SET search_path=pg_catalog;
SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."table",x.name),'[]'::jsonb) FROM (
 SELECT c.relname AS "table",t.tgname AS name,p.proname AS routine,t.tgenabled AS enabled,
 t.tgconstraint<>0 AS is_constraint,t.tgnargs AS arg_count,t.tgqual IS NOT NULL AS conditional,
 NULL::text AS hold_reason,pg_get_triggerdef(t.oid) AS definition
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE n.nspname='public' AND NOT t.tgisinternal) x;"""))
    expected=sorted((r for r in rows if not r['hold_reason']),key=lambda r:(r['table'],r['name']))
    if actual!=expected:
        raise ValueError('Public trigger catalog mismatch')
    routines.verify(routines.load())
    print('108 exact public triggers verified; 4 held; 2 deferred constraint triggers restored; no client EXECUTE restored.')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['sql','verify','summary'])
    a=parser.parse_args()
    rows=load()
    sql=ddl(rows)
    if a.mode=='sql':print(sql,end='')
    elif a.mode=='verify':verify(rows)
    else:print('108 screened triggers, 4 withheld.')
if __name__=='__main__':
    try:main()
    except (ValueError,subprocess.CalledProcessError) as e:
        print(e,file=sys.stderr)
        sys.exit(1)
