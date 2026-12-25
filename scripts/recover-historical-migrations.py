"""Export historical SQL from a read-only source; never apply to production."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import os

RISK = re.compile(r"https?://|postgres(?:ql)?://|eyJ[A-Za-z0-9_-]+\.|(?:api[_-]?key|password|secret|authorization|bearer|token|credential|vault)|\\\\|\b(?:COPY|INSERT|UPDATE|DELETE|TRUNCATE|DO|EXECUTE|ALTER SYSTEM|CREATE EXTENSION)\b", re.I)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--output", default="docs/historical-recovery")
    args = p.parse_args()
    root = pathlib.Path(args.output)
    root.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, PGOPTIONS="-c default_transaction_read_only=on")
    # Connection is supplied via libpq environment, never command arguments.
    query = "select coalesce(json_agg(row_to_json(m) order by version),'[]'::json) from (select version,name,statements from supabase_migrations.schema_migrations) m"
    rows = json.loads(subprocess.check_output(["psql","-X","-At","-v","ON_ERROR_STOP=1","-c",query],env=env,text=True))
    manifest = []
    for row in rows:
        version = row["version"]
        if not re.fullmatch(r"[0-9]{14}",version):
            raise ValueError("Invalid migration version")
        sql = "\n".join(row["statements"] or [])
        digest = hashlib.sha256(sql.encode()).hexdigest()
        held = not sql or bool(RISK.search(sql))
        manifest.append({"version":version,"sha256":digest,"status":"held" if held else "review_required"})
        # No raw held SQL or migration names are persisted.
        if not held:
            (root / (version+".sql")).write_text(sql,encoding="utf-8")
    (root/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    print("Inventory:",len(manifest),"Held:",sum(x["status"]=="held" for x in manifest))
if __name__ == "__main__":
    main()
