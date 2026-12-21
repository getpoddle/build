#!/usr/bin/env python3
"""Build/check a data-free Frankfurt relational foundation, ONLY in disposable CI."""
import argparse
import json
import pathlib
import re
import sys
import subprocess
from collections import Counter

ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE=ROOT/'docs/frankfurt-history/baseline'
DB='frankfurt_baseline_test'
IDENT=re.compile(r'[a-z_][a-z0-9_]*\Z')
TYPES={'bigint','boolean','date','integer','jsonb','numeric','text','text[]',
       'timestamp with time zone','tsvector','uuid','uuid[]','stripe_order_status',
       'stripe_subscription_status'}
NUMERIC=re.compile(r'numeric\([1-9][0-9]*,[0-9]+\)\Z')
DEFAULT_FUNCTIONS={'now()','gen_random_uuid()','auth.uid()','CURRENT_DATE','true','false',
    "(now() + '7 days'::interval)","(now() + '24:00:00'::interval)",
    "(gen_random_uuid())::text",
    "(date_trunc('month'::text, (now() AT TIME ZONE 'utc'::text)))::date"}
CHECK_FUNCTIONS={'check','and','or','any','extract','trim','btrim','char_length','jsonb_typeof','length','lower','num_nonnulls'}
INDEX_FUNCTIONS={'and','any','where','btree','gin','lower'}
GUARD=f"""DO $guard$
BEGIN
 IF current_database() <> '{DB}' OR EXISTS (
 SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')
 ) THEN RAISE EXCEPTION 'Refusing baseline replay: disposable empty test database required'; END IF;
END $guard$;
SET search_path=public,pg_catalog;
SET standard_conforming_strings=on;
"""

def ident(x):
    if not isinstance(x,str) or not IDENT.fullmatch(x):
        raise ValueError(f'Unsupported identifier: {x!r}')
    return '"'+x+'"'

def literal(x):
    if not isinstance(x,str) or not re.fullmatch(r'[A-Za-z0-9_ .-]+',x):
        raise ValueError('Unreviewed enum label')
    return "'"+x.replace("'","''")+"'"

def type_sql(x):
    if x not in TYPES and not NUMERIC.fullmatch(x):
        raise ValueError(f'Unreviewed column type: {x!r}')
    return x

def default_sql(x):
    if x in DEFAULT_FUNCTIONS or re.fullmatch(r'-?[0-9]+(?:\.[0-9]+)?',x):
        return x
    if re.fullmatch(r"'[A-Za-z0-9_ .{}\[\]-]*'::(?:text(?:\[\])?|jsonb|uuid\[\]|stripe_order_status|stripe_subscription_status)",x):
        return x
    raise ValueError(f'Unreviewed default expression: {x!r}')

def expression(value):
    # Mask single-quoted SQL literals, retaining outside syntax for statement
    # delimiter/unsafe-token checks. Standard-conforming strings are forced.
    if not isinstance(value,str):
        raise ValueError('Expected SQL expression')
    masked=re.sub(r"'(?:[^']|'')*'","''",value)
    if "'" in masked.replace("''","") or re.search(r';|--|/\*|\*/|\\|\$',masked):
        raise ValueError('Unexpected statement separator or syntax')
    if re.search(r'\b(?:COPY|CALL|DO|EXECUTE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|SELECT)\b',masked,re.I):
        raise ValueError('Unexpected statement keyword')
    if re.search(r'https?://|postgres(?:ql)?://|sk_live_|eyJ[A-Za-z0-9_-]+\.|\bBearer\s',value,re.I):
        raise ValueError('Possible sensitive or external expression')
    return masked

def calls(masked):
    return {m.lower() for m in re.findall(r'\b([a-z_][a-z0-9_.]*)\s*\(',masked,re.I)}

def load():
    tables=[]
    for path in sorted(BASE.glob('tables-*.json')):
        tables.extend(json.loads(path.read_text()))
    enums=json.loads((BASE/'enums.json').read_text())
    if not tables or len({t['name'] for t in tables})!=len(tables):
        raise ValueError('Empty or duplicate table manifest')
    if len({e['name'] for e in enums})!=len(enums):
        raise ValueError('Duplicate enum')
    for t in tables:
        ident(t['name'])
        if t['persistence']!='p' or t['generated_columns']!=0 or not t['rls']:
            raise ValueError('Unsupported persistence/generated column or RLS disabled')
        if len({c[0] for c in t['columns']})!=len(t['columns']):
            raise ValueError('Duplicate column')
    return sorted(tables,key=lambda t:t['name']),sorted(enums,key=lambda e:e['name'])

def make_sql(tables,enums):
    result=[GUARD]
    for e in enums:
        result.append(f'CREATE TYPE public.{ident(e["name"])} AS ENUM ('+', '.join(map(literal,e['labels']))+');')
    for t in tables:
        cols=[]
        for name,typ,not_null,identity,seq,default in t['columns']:
            col=f'{ident(name)} {type_sql(typ)}'
            if identity:
                if identity not in ('a','d') or seq is None or default is not None:
                    raise ValueError('Unsupported identity')
                values=[seq[k] for k in ('start','increment','min','max','cache')]
                if not all(isinstance(v,str) and re.fullmatch(r'-?[0-9]+',v) for v in values):
                    raise ValueError('Non-exact identity sequence option')
                start,inc,minimum,maximum,cache=values
                col+=f" GENERATED {'ALWAYS' if identity=='a' else 'BY DEFAULT'} AS IDENTITY (SEQUENCE NAME public.{ident(seq['name'])} START WITH {start} INCREMENT BY {inc} MINVALUE {minimum} MAXVALUE {maximum} CACHE {cache} {'CYCLE' if seq['cycle'] else 'NO CYCLE'})"
            elif seq is not None:
                raise ValueError('Non-identity sequence requires separate review')
            if default is not None:
                col+=' DEFAULT '+default_sql(default)
            if not_null:
                col+=' NOT NULL'
            cols.append(col)
        table='public.'+ident(t['name'])
        result.append(f'CREATE TABLE {table} (\n  '+',\n  '.join(cols)+'\n);')
        result.append(f'ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;')
        if t['force_rls']:
            result.append(f'ALTER TABLE {table} FORCE ROW LEVEL SECURITY;')
        result.append(f'REVOKE ALL ON TABLE {table} FROM PUBLIC;')
    def constraint(t,c):
        name,kind,definition=c
        # Exact, non-secret public-domain validation regex, reviewed separately.
        reviewed_citation = (t['name'],name,kind,definition)==('ai_visibility_observations','ai_visibility_observations_check','c', "CHECK (\nCASE\n    WHEN (outcome = ANY (ARRAY['Cited'::text, 'Recommended with citation'::text])) THEN (citation ~ '^https://(www\\.)?poddleme\\.com(/|$)'::text)\n    ELSE (citation = ''::text)\nEND)")
        masked=expression(definition.replace('https://','') if reviewed_citation else definition)
        prefix={'p':'PRIMARY KEY (','u':'UNIQUE (','c':'CHECK (','f':'FOREIGN KEY ('}.get(kind)
        if not prefix or not definition.startswith(prefix):
            raise ValueError(f'Unexpected constraint {name}')
        if kind=='c' and calls(masked)-CHECK_FUNCTIONS-({'when','then','else'} if reviewed_citation else set()):
            raise ValueError(f'Unreviewed check function {name}: {calls(masked)-CHECK_FUNCTIONS}')
        return f'ALTER TABLE public.{ident(t["name"])} ADD CONSTRAINT {ident(name)} {definition};'
    for kind in ('p','u','c'):
        for t in tables:
            result.extend(constraint(t,c) for c in t['constraints'] if c[1]==kind)
    for t in tables:
        for name,is_unique,definition in t['indexes']:
            masked=expression(definition)
            prefix=f"CREATE {'UNIQUE ' if is_unique else ''}INDEX {name} ON public.{t['name']} USING "
            ident(name)
            if not definition.startswith(prefix) or not re.match(r'(btree|gin)\s*\(',definition[len(prefix):]):
                raise ValueError(f'Unexpected index {name}')
            if calls(masked)-INDEX_FUNCTIONS:
                raise ValueError(f'Unreviewed index function {name}')
            result.append(definition+';')
    for t in tables:
        result.extend(constraint(t,c) for c in t['constraints'] if c[1]=='f')
    return '\n'.join(result)+'\n'

def expected(tables,enums):
    tbls=[{**{k:t[k] for k in ('name','rls','force_rls','persistence','generated_columns')},
      'columns':[dict(zip(('name','type','not_null','identity','sequence'),c[:5])) for c in t['columns']]} for t in tables]
    defaults=[{'table_name':t['name'],'column_name':c[0],'definition':c[5]} for t in tables for c in t['columns'] if c[5] is not None]
    constraints=[{'table_name':t['name'],'name':c[0],'type':c[1],'definition':c[2]} for t in tables for c in t['constraints']]
    indexes=[{'table_name':t['name'],'name':i[0],'unique':i[1],'definition':i[2]} for t in tables for i in t['indexes']]
    return {'table':tbls,'enum':enums,'default':defaults,'constraint':constraints,'index':indexes}

def read_export(kind):
    q=(BASE/(kind+'-shape-export.sql')).read_text().strip().removesuffix(';')
    wrapped=f"SET search_path=public,pg_catalog; SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM ({q}) x;"
    # Hard-coded local host and database, cannot use the production connection.
    p=subprocess.run(['psql','-X','-qAt','-h','127.0.0.1','-U','postgres','-d',DB,'-v','ON_ERROR_STOP=1','-c',wrapped],
        capture_output=True,text=True,check=True)
    return json.loads(p.stdout)

def canonical(x):
    return sorted(json.dumps(r,sort_keys=True,separators=(',',':')) for r in x)

def verify(tables,enums):
    wanted=expected(tables,enums)
    for kind,rows in wanted.items():
        got=read_export(kind)
        if canonical(rows)!=canonical(got):
            a,b=set(canonical(rows)),set(canonical(got))
            raise ValueError(f'{kind} parity mismatch: expected {len(rows)}, found {len(got)}; missing {len(a-b)}, unexpected {len(b-a)}. First missing: {sorted(a-b)[:1]}; first unexpected: {sorted(b-a)[:1]}')
        print(f'{kind} parity: {len(rows)} exact')
    data_check='SELECT '+'+'.join(f'(SELECT count(*) FROM public.{ident(t["name"])})' for t in tables)
    p=subprocess.run(['psql','-X','-qAt','-h','127.0.0.1','-U','postgres','-d',DB,'-v','ON_ERROR_STOP=1','-c',data_check],
        capture_output=True,text=True,check=True)
    if p.stdout.strip()!='0':
        raise ValueError('Unexpected data in schema-only baseline')
    print('All reconstructed application tables are empty.')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['sql','verify','summary'])
    args=parser.parse_args()
    tables,enums=load()
    if args.mode=='sql': print(make_sql(tables,enums),end='')
    elif args.mode=='verify': verify(tables,enums)
    else:
        print(json.dumps({k:len(v) for k,v in expected(tables,enums).items()}))
        print('columns',sum(len(t['columns']) for t in tables))
        print('constraint types',dict(Counter(c[1] for t in tables for c in t['constraints'])))
        make_sql(tables,enums)
        print('Review-only generator passed; not a deployable complete schema.')
if __name__=='__main__':
    try: main()
    except (ValueError,subprocess.CalledProcessError) as e:
        print(e,file=sys.stderr);sys.exit(1)
