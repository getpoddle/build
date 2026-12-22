#!/usr/bin/env python3
"""Verify an explicitly bounded historical prefix and print isolated replay paths."""
import argparse
import hashlib
import pathlib
import sys
import importlib.util
root = pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('audit',root/'scripts/frankfurt-history-audit.py')
audit=importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--count',type=int,choices=(12,64,70),default=12)
args=parser.parse_args()
rows=audit.load_manifest(root/'docs/frankfurt-history')
if len(rows)<args.count:
    raise SystemExit('Incomplete manifest')
for row in rows[:args.count]:
    version=row['version']
    if row['match']=='unresolved':
        # Review-only recovery, never a migration in supabase/migrations.
        path=root/'docs/frankfurt-history'/f'{version}_{row["name"]}.review.sql'
    else:
        path=root/row['path']
    data=path.read_bytes()
    blob=hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
    expected=row['stored_blob'] if row['match']=='exact' else row['decoded_blob']
    if expected!=blob:
        raise SystemExit(f'Source hash mismatch: {version}')
    print(path.relative_to(root))
