"""Replay a complete reviewed recovery into a disposable local Supabase database."""
import hashlib
import json
import pathlib
import subprocess
import sys
import os

def main():
    root = pathlib.Path(sys.argv[1])
    rows = json.loads((root / "manifest.json").read_text())
    if not rows or len({r["version"] for r in rows}) != len(rows):
        raise SystemExit("Empty or duplicate migration inventory")
    # Require explicit human review of every original migration.
    for row in rows:
        version = row["version"]
        if len(version) != 14 or not version.isascii() or not version.isdigit():
            raise SystemExit("Invalid version")
        if row["status"] != "approved":
            raise SystemExit("Unapproved migration: " + version)
        path = root / (version + ".sql")
        if hashlib.sha256(path.read_bytes()).hexdigest() != row["sha256"]:
            raise SystemExit("Integrity mismatch: " + version)
    # Only use a local Supabase instance; ignore inherited libpq connection settings.
    env = {k:v for k,v in os.environ.items() if not k.startswith("PG")}
    env["PGPASSWORD"] = "postgres"
    cmd = ["psql","-X","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1"]
    # Refuse a database that already contains application tables.
    count = subprocess.check_output(cmd+["-At","-c","select count(*) from pg_tables where schemaname='public'"],env=env,text=True).strip()
    if count != "0":
        raise SystemExit("Replay requires a fresh disposable local database")
    for row in sorted(rows,key=lambda r:r["version"]):
        subprocess.run(cmd+["-f",str(root/(row["version"]+".sql"))],env=env,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        print("Replayed",row["version"])
    print("Historical replay passed; application regression tests still required")
if __name__ == "__main__":
    main()
