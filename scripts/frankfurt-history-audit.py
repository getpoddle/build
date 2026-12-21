#!/usr/bin/env python3
"""Read-only, content-addressed Frankfurt migration history reconciliation.

This intentionally cannot execute historical SQL, change history, or repair status.
Print a query for the Frankfurt SQL executor; all results contain hashes/counts only.
"""
import argparse
import csv
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
HEADER = ('version', 'name', 'stored_blob', 'decoded_blob', 'escaped_start', 'match', 'ref', 'path')
SHA = re.compile(r'[0-9a-f]{40}\Z')
VERSION = re.compile(r'[0-9]{14}\Z')
PATH = re.compile(r'(?:supabase/migrations(?:_archive)?|docs)/[A-Za-z0-9_.-]+\.sql\Z')

def load_manifest(directory):
    rows = []
    for path in sorted(directory.glob('manifest-*.tsv')):
        with path.open(encoding='utf-8', newline='') as file:
            reader = csv.DictReader(file, delimiter='\t')
            if tuple(reader.fieldnames or ()) != HEADER:
                raise ValueError(f'Invalid columns: {path.name}')
            rows.extend(reader)
    if not rows:
        raise ValueError('Empty manifest')
    seen = set()
    for r in rows:
        v = r['version']
        if not VERSION.fullmatch(v) or v in seen:
            raise ValueError('Invalid or duplicate version')
        seen.add(v)
        if not all(SHA.fullmatch(r[k]) for k in ('stored_blob','decoded_blob')):
            raise ValueError(f'Invalid Git hash: {v}')
        if r['escaped_start'] not in ('0','1') or r['match'] not in ('exact','decoded','unresolved'):
            raise ValueError(f'Invalid classification: {v}')
        if r['match'] == 'unresolved':
            if r['ref'] or r['path']:
                raise ValueError(f'Unresolved version has unexpected source: {v}')
        elif not SHA.fullmatch(r['ref']) or not PATH.fullmatch(r['path']):
            raise ValueError(f'Invalid canonical source: {v}')
    return sorted(rows, key=lambda x:x['version'])

def verify_git(rows):
    for r in rows:
        if r['match'] == 'unresolved':
            continue
        result = subprocess.run(['git','rev-parse','--verify',r['ref']+':'+r['path']],
                                check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        expected = r['stored_blob'] if r['match']=='exact' else r['decoded_blob']
        if result.stdout.strip() != expected:
            raise ValueError(f'Canonical source changed or did not match: {r["version"]}')

def make_query(rows):
    values = ',\n'.join("('%s','%s','%s',%s,'%s')" % (
        r['version'],r['stored_blob'],r['decoded_blob'],'true' if r['escaped_start']=='1' else 'false',r['match'])
        for r in rows)
    # No migration SQL leaves the database. Hash the exact reconstruction,
    # including statement separators, whitespace, and UTF-8 bytes.
    return f"""WITH expected(version,stored_blob,decoded_blob,escaped_start,match) AS (VALUES
{values}
), actual_source AS (
 SELECT version,array_to_string(statements,';') AS raw,
 EXISTS(SELECT 1 FROM unnest(statements) t WHERE left(t,2)=chr(92)||'n') AS escaped_start
 FROM supabase_migrations.schema_migrations
), actual_decoded AS (
 SELECT *,replace(raw,chr(92)||'n',chr(10)) AS decoded FROM actual_source
), actual AS (
 SELECT version,escaped_start,
 encode(extensions.digest(convert_to('blob '||octet_length(raw)::text,'UTF8')||decode('00','hex')||convert_to(raw,'UTF8'),'sha1'),'hex') stored_blob,
 encode(extensions.digest(convert_to('blob '||octet_length(decoded)::text,'UTF8')||decode('00','hex')||convert_to(decoded,'UTF8'),'sha1'),'hex') decoded_blob
 FROM actual_decoded
), verdict AS (
 SELECT coalesce(e.version,a.version) AS version, e.match,
 CASE WHEN e.version IS NULL THEN 'unexpected_live_version'
 WHEN a.version IS NULL THEN 'missing_live_version'
 WHEN a.stored_blob IS DISTINCT FROM e.stored_blob OR a.decoded_blob IS DISTINCT FROM e.decoded_blob OR a.escaped_start IS DISTINCT FROM e.escaped_start THEN 'history_drift'
 WHEN e.match='unresolved' THEN 'unresolved_source'
 WHEN e.match='decoded' THEN 'canonical_encoding_match'
 ELSE 'canonical_exact_match' END AS status
 FROM expected e FULL JOIN actual a USING(version)
)
SELECT status,count(*) AS versions FROM verdict GROUP BY status ORDER BY status;
"""

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest',type=pathlib.Path,default=ROOT/'docs/frankfurt-history')
    parser.add_argument('--verify-git',action='store_true',help='Check the pinned commits are available and match; requires full Git history')
    parser.add_argument('--sql',action='store_true',help='Print read-only inventory comparison SQL; never connects or changes a database')
    args=parser.parse_args()
    rows=load_manifest(args.manifest)
    if args.verify_git:
        verify_git(rows)
    if args.sql:
        print(make_query(rows),end='')
    else:
        for kind in ('exact','decoded','unresolved'):
            print(kind, sum(r['match']==kind for r in rows))
        print('RELEASE BLOCKED: live history comparison, unresolved-source review, isolated replay, and branch-status verification required.')
if __name__=='__main__':
    try: main()
    except (ValueError,subprocess.CalledProcessError) as error:
        print(f'Audit failed: {error}',file=sys.stderr)
        sys.exit(1)
