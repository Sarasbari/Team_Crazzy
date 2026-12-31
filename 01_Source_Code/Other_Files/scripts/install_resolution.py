"""First installation only. Receive Windows user-protected account hashes on stdin."""
import asyncio
import asyncpg
import csv
import json
from pathlib import Path
import sys
from urllib.parse import urlparse


async def install():
    env = dict(line.split("=",1) for line in Path(".env.local").read_text(
        encoding="utf-8-sig").splitlines() if "=" in line and not line.startswith("#"))
    dsn = env["DATABASE_URL"].strip().strip('"')
    project = urlparse(env["NEXT_PUBLIC_SUPABASE_URL"].strip().strip('"')).hostname.split(".")[0]
    parsed = urlparse(dsn)
    if project not in (parsed.hostname.split(".") + parsed.username.split(".")):
        raise ValueError("Database and REST project do not match")
    schema_only = sys.argv[1:]==["--schema-only"]
    members = [] if schema_only else json.load(sys.stdin)
    with open("Database/data/grievance_category_master.csv",encoding="utf-8-sig") as source:
        categories = list(csv.DictReader(source))
    protected = {c["responsible_department_id"] for c in categories
                 if "True" in (c["sensitive"],c["identity_hiding"])}
    db = await asyncpg.connect(dsn,ssl="require",timeout=15,statement_cache_size=0)
    try:
        async with db.transaction():
            await db.execute("set local search_path=public,extensions; set local lock_timeout='4s'")
            installed = await db.fetchval("select to_regclass('resolution_members') is not null")
            if installed and (schema_only or await db.fetchval("select exists(select from resolution_members)")):
                raise RuntimeError("Existing installation. No memberships changed.")
            policies = await db.fetch("select category_id,responsible_department_id,sla_days,sensitive,identity_hiding from category_master")
            if len(policies)!=30 or set(map(tuple,policies)) != {
                (c["category_id"],c["responsible_department_id"],int(c["sla_days"]),
                 c["sensitive"]=="True",c["identity_hiding"]=="True") for c in categories}:
                raise ValueError("Category policy mismatch")
            departments = await db.fetch("select department_id from departments")
            roles = {"Mira":"officer","Inspector":"officer","Dev":"admin","Asha":"admin"}
            for dept, in departments:
                roles["Lead "+dept]="department"
                roles["Crew "+dept]="worker"
            if len(members)==5:
                roles={name:roles[name] for name in ("Mira","Inspector","Dev","Lead D002","Crew D002")}
            if not schema_only and (len(roles)!=len(members) or roles!={m["person"]:m["role"] for m in members}):
                raise ValueError("Unexpected roster")
            scripts=sorted(Path("Database/supabase/migrations").glob("20261218000[2-7]_*.sql"))
            if len(scripts)!=6:
                raise ValueError("Incomplete migration set")
            if not installed:
                await db.execute("\n".join(p.read_text(encoding="utf-8-sig") for p in scripts))
            elif not await db.fetchval("select to_regprocedure('resolution_finalize(text,jsonb)') is not null and to_regprocedure('resolution_workspace(text,text,jsonb)') is not null"):
                raise RuntimeError("Partial installation")
            rows=[]
            for m in members:
                dept=m["person"].split()[-1] if m["role"] in ("department","worker") else None
                rows.append((m["id"],m["person"],m["role"],dept,m["person"]=="Mira" or dept in protected,m["hash"]))
            await db.executemany("""insert into resolution_members
                (id,person,role,department,clearance,credential,district,valid_until)
                values ($1,$2,$3,$4,$5,$6,'Nanded',now()+interval '30 days')""",rows)
            if await db.fetchval("""select exists(select from pg_proc where pronamespace='public'::regnamespace
                and proname like 'resolution_%' and (has_function_privilege('anon',oid,'execute')
                or has_function_privilege('authenticated',oid,'execute')))"""):
                raise RuntimeError("Unexpected public function privilege")
            await db.execute("set local role service_role")
            await db.fetchval("select resolution_workspace(repeat('0',64),'logout','{}')")
            await db.execute("notify pgrst,'reload schema'")
        print("Resolution schema ready. New expiring memberships:",len(rows))
    finally:
        await db.close()


if __name__=="__main__":
    try:
        asyncio.run(install())
    except asyncpg.PostgresError as exc:
        print("Transaction failed",exc.sqlstate,exc.message[:140])
        sys.exit(1)
