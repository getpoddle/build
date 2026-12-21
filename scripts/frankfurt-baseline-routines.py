#!/usr/bin/env python3
"""Replay exact screened routine definitions in empty disposable CI, never call them."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import sys

BASE = pathlib.Path(__file__).resolve().parents[1] / 'docs/frankfurt-history/baseline'
DB = 'frankfurt_baseline_test'
EXPECTED_TOTAL = 324
EXPECTED_HELD = 9
SENSITIVE = re.compile(
    r'https?://|postgres(?:ql)?://|\bbearer\s|sk_live_|eyj[a-z0-9_-]+\.|'
    r'password|secret|vault\.|net\.|cron\.|dblink|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|'
    r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|-----begin\s|'
    r"'[A-Za-z0-9_+/=-]{48,}'", re.I
)
GUARD = """DO $guard$
BEGIN
 IF current_database() <> 'frankfurt_baseline_test'
 OR (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 159
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public') <> 226
 OR (SELECT count(*) FROM pg_views WHERE schemaname='public') <> 2
 OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
 THEN RAISE EXCEPTION 'Refusing routine replay: exact isolated prerequisites required'; END IF;
END $guard$;
SET search_path=public,pg_catalog;
SET standard_conforming_strings=on;
SET check_function_bodies=off;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
"""

def checked(row):
    """Accept only a pinned pg_get_functiondef wrapper, not arbitrary SQL."""
    if row['held'] or row['definition'] is None:
        raise ValueError('Held routine cannot be replayed')
    d = row['definition']
    if (hashlib.sha256(d.encode()).hexdigest() != row['sha256']
            or len(d.encode()) != row['bytes']):
        raise ValueError('Source routine hash/byte mismatch')
    reviewed_url = (row['name']=='get_supabase_url' and row['sha256']=='9e43933bcc981cd1e621cf8bc1f16bd61434af5570462961d3a74ab0c0006dfa')
    screened = d.replace('https://bggdthmhcanzzuqkztdo.supabase.co','') if reviewed_url else d
    if SENSITIVE.search(screened):
        raise ValueError('Unreviewed sensitive or external routine')
    if (row['kind'] != 'f' or row['language'] not in {'sql','plpgsql'}
            or row['volatility'] not in {'i','s','v'}
            or not re.fullmatch(r'[a-z_][a-z0-9_]*', row['name'])):
        raise ValueError('Unsupported routine metadata')
    # PostgreSQL deparser wraps the whole body in dollar quotes. The body is
    # stored, never evaluated; disallow additional top-level statements.
    if d.count('$function$') != 2:
        raise ValueError('Expected exactly one dollar-quoted function body')
    header, body, tail = d.split('$function$')
    if not tail.strip() in {'', ';'} or not body.strip():
        raise ValueError('Unexpected trailing SQL or empty routine body')
    lines = header.splitlines()
    if len(lines) < 4 or lines[-1] != 'AS ':
        raise ValueError('Unexpected routine wrapper')
    signature = lines[0]
    prefix = 'CREATE OR REPLACE FUNCTION public.' + row['name'] + '('
    if not signature.startswith(prefix) or not signature.endswith(')'):
        raise ValueError('Routine signature mismatch')
    if not re.fullmatch(r"[a-zA-Z0-9_ ,().\[\]'\x22{}:=+\-]+", signature):
        raise ValueError('Unexpected signature syntax')
    if not re.fullmatch(r" RETURNS [a-zA-Z0-9_ ,().\[\]\x22]+", lines[1]):
        raise ValueError('Unexpected return type syntax')
    if lines[2] != ' LANGUAGE ' + row['language']:
        raise ValueError('Language mismatch')
    # Defaults in the signature may only be simple literal/null/empty-array
    # expressions with reviewed casts; no executable expressions.
    defaults = re.findall(r' DEFAULT (.*?)(?=, |\)$)', signature)
    if signature.count(' DEFAULT ') != len(defaults):
        raise ValueError('Unexpected default argument syntax')
    for value in defaults:
        if not re.fullmatch(r"(?:NULL|false|true|-?[0-9]+|ARRAY\[\]|'[a-zA-Z0-9_{} -]*')(?:\:\:(?:text(?:\[\])?|integer|boolean|uuid|date|jsonb|numeric|timestamp with time zone))?", value):
            raise ValueError('Unreviewed default argument')
    # Outside the body, only observed deparser attributes are permitted.
    allowed_attrs = {' IMMUTABLE', ' IMMUTABLE STRICT', ' STABLE', ' SECURITY DEFINER',
                     ' STABLE SECURITY DEFINER', ' SET row_security TO \'off\''}
    allowed_paths = {" SET search_path TO ''", " SET search_path TO 'public'",
                     " SET search_path TO 'public', 'pg_temp'",
                     " SET search_path TO 'public', 'auth'",
                     " SET search_path TO 'pg_catalog', 'public'",
                     " SET search_path TO 'auth'"}
    if reviewed_url:
        allowed_paths.add(" SET search_path TO 'public', 'extensions'")
    attrs = lines[3:-1]
    if any(line not in allowed_attrs | allowed_paths for line in attrs):
        raise ValueError('Unreviewed routine attribute')
    if row['security_definer'] != any('SECURITY DEFINER' in s for s in attrs):
        raise ValueError('Security definer mismatch')
    if any(x in header for x in (';', '--', '/*', '*/', '\\', '$')):
        raise ValueError('Unexpected header statement syntax')
    return d.rstrip().removesuffix(';') + ';'

def load():
    rows = [r for p in sorted(BASE.glob('routines-*.json')) for r in json.loads(p.read_text())]
    if len(rows) != EXPECTED_TOTAL or len({(x['name'], x['args']) for x in rows}) != len(rows):
        raise ValueError('Routine inventory missing or duplicated')
    if sum(x['held'] for x in rows) != EXPECTED_HELD:
        raise ValueError('Unexpected held inventory')
    for row in rows:
        if not re.fullmatch(r'[a-f0-9]{64}',row['sha256']):
            raise ValueError('Invalid source fingerprint')
        if row['held']:
            if row['definition'] is not None or not row['hold_reason']:
                raise ValueError('Held routine leaked into replay')
        else:
            checked(row)
    return rows

def sql(rows):
    return '\n'.join([GUARD, *(checked(r) for r in rows if not r['held']),
        'REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;',
        'SET check_function_bodies=on;']) + '\n'

def query(q):
    p = subprocess.run(['psql','-X','-qAt','-h','127.0.0.1','-U','postgres','-d',DB,
                        '-v','ON_ERROR_STOP=1','-c',q],capture_output=True,text=True,check=True)
    return p.stdout.strip()

def verify(rows):
    expected = {(r['name'],r['args']):(r['result'],r['language'],r['volatility'],r['security_definer'],r['sha256'])
                for r in rows if not r['held']}
    actual = json.loads(query("""SET search_path=public,pg_catalog;
SELECT coalesce(jsonb_agg(jsonb_build_object(
 'name',p.proname,'args',pg_get_function_identity_arguments(p.oid),
 'result',pg_get_function_result(p.oid),'language',l.lanname,'volatility',p.provolatile::text,
 'security_definer',p.prosecdef,
 'sha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'))),'[]'::jsonb)
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
JOIN pg_language l ON l.oid=p.prolang WHERE n.nspname='public';"""))
    got = {(r['name'],r['args']):(r['result'],r['language'],r['volatility'],r['security_definer'],r['sha256']) for r in actual}
    if expected != got or len(actual) != len(expected):
        missing = sorted(expected.keys()-got.keys())
        extra = sorted(got.keys()-expected.keys())
        changed = sorted(k for k in expected.keys() & got.keys() if expected[k]!=got[k])
        raise ValueError(f'Routine parity mismatch: missing={missing[:5]}, extra={extra[:5]}, changed={changed[:5]}')
    if query("""SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND (
 has_function_privilege('anon',p.oid,'EXECUTE')
 OR has_function_privilege('authenticated',p.oid,'EXECUTE')
 OR has_function_privilege('service_role',p.oid,'EXECUTE')
 OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE a.grantee<>p.proowner AND a.privilege_type='EXECUTE'));""") != '0':
        raise ValueError('Recovered routine unexpectedly executable by a non-owner')
    print(f'Exact routine catalog parity: {len(expected)} definitions; {EXPECTED_HELD} held; no client EXECUTE grants.')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['sql','verify','summary'])
    args = parser.parse_args()
    rows = load()
    if args.mode == 'sql':
        print(sql(rows),end='')
    elif args.mode == 'verify':
        verify(rows)
    else:
        print(f'{len(rows)} inventoried; {len(rows)-EXPECTED_HELD} hash-pinned definitions; {EXPECTED_HELD} held.')

if __name__ == '__main__':
    try:
        main()
    except (ValueError, subprocess.CalledProcessError) as e:
        print(e,file=sys.stderr)
        sys.exit(1)
