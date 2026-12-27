#!/usr/bin/env python3
"""Provision idempotent hosted-demo fixtures and private staff credentials.

Derived from scripts/seed-city.ts for the existing hosted Supabase project
(`DATABASE_URL`). It never recreates LIVE rows, never rotates credentials for
Supabase-Auth-linked staff, and never prints secrets. Generated credentials are
written only to a private local JSON file (mode 600).

Usage:
  uv run --with asyncpg python scripts/provision-hosted-demo.py --dry-run
  uv run --with asyncpg python scripts/provision-hosted-demo.py
  uv run --with asyncpg python scripts/provision-hosted-demo.py --rotate

Requires asyncpg (already needed by scripts/install_resolution.py).
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import hashlib
import json
import os
import re
import secrets
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

try:
    import asyncpg
except ImportError:
    sys.stderr.write(
        "asyncpg is required. Run with: uv run --with asyncpg python scripts/provision-hosted-demo.py\n"
    )
    raise SystemExit(2)

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ENV_FILE = REPO_ROOT / ".env.local"
SEED_CSV = REPO_ROOT / "data" / "mock_grievance_history.csv"
DEPARTMENTS_CSV = REPO_ROOT / "data" / "department_directory.csv"
DEFAULT_SECRET_FILE = Path(
    os.environ.get(
        "NIVARAN_HOSTED_DEMO_SECRET_FILE",
        Path.home() / ".local" / "share" / "nivaranos" / "hosted-demo-secrets.json",
    )
)

RESIDENT_REVIEWER = "22222222-2222-4222-8222-222222222222"
PUBLISHER = "33333333-3333-4333-8333-333333333333"
NOTICE_NAMESPACE = uuid.UUID("7f5c9e80-7b2e-4d26-9aac-0f0d3a2d6f19")
HORIZON = "now() + interval '90 days'"

REQUIRED_TABLES = (
    "grievances",
    "departments",
    "resolution_members",
    "resolution_sessions",
    "resolution_orders",
    "resolution_cases",
    "resolution_events",
    "citizen_profiles",
    "citizen_cases",
    "village_items",
    "discovery_places",
    "discovery_threshold",
    "residence_reviewers",
    "issue_reviewers",
    "village_grants",
    "collective_staff",
)
REQUIRED_FUNCTIONS = (
    "resolution_workspace(text,text,jsonb)",
    "resolution_api(text,text,jsonb)",
    "publication_review(uuid,jsonb)",
    "village_board(uuid,jsonb)",
    "citizen_account(uuid,jsonb)",
)


def die(message: str) -> "NoReturn":
    sys.stderr.write(f"error: {message}\n")
    raise SystemExit(1)


def load_env(path: Path) -> dict[str, str]:
    if not path.exists():
        die(f"environment file not found: {path}")
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            values[key] = value
    return values


def safe_error(exc: BaseException, secrets_to_mask: list[str]) -> str:
    text = str(exc)
    for value in secrets_to_mask:
        if value:
            text = text.replace(value, "<redacted>")
    text = " ".join(text.split())
    return f"{type(exc).__name__}: {text[:280]}"


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def load_fixture_data() -> tuple[list[str], list[str]]:
    if not SEED_CSV.exists():
        die(f"missing verified seed CSV: {SEED_CSV}")
    rows = list(csv.DictReader(SEED_CSV.open(encoding="utf-8-sig")))
    if not rows:
        die("seed CSV is empty")
    fixture_ids = [row["grievance_id"] for row in rows]
    if any(not item for item in fixture_ids) or len(set(fixture_ids)) != len(fixture_ids):
        die("seed CSV has invalid or duplicate grievance IDs")

    # Same receipt selection as scripts/seed-city.ts (first three safe rows per status).
    counts: dict[str, int] = {}
    receipt_ids: list[str] = []
    for row in rows:
        status = row["status"]
        if (
            row["sensitive"] == "False"
            and row["identity_hiding"] == "False"
            and counts.get(status, 0) < 3
        ):
            counts[status] = counts.get(status, 0) + 1
            receipt_ids.append(row["grievance_id"])
    return fixture_ids, receipt_ids


def expected_departments() -> list[str]:
    if not DEPARTMENTS_CSV.exists():
        die(f"missing department directory CSV: {DEPARTMENTS_CSV}")
    rows = list(csv.DictReader(DEPARTMENTS_CSV.open(encoding="utf-8-sig")))
    ids = [row["department_id"] for row in rows]
    if len(ids) != 20 or any(not re.fullmatch(r"D\d{3}", item) for item in ids):
        die("department directory did not match the expected 20 Nanded departments")
    return ids


def expected_roster(departments: list[str]) -> list[dict[str, str | None]]:
    roster: list[dict[str, str | None]] = [
        {"person": "Mira", "role": "officer", "department": None},
        {"person": "Inspector", "role": "officer", "department": None},
        {"person": "Dev", "role": "admin", "department": None},
        {"person": "Asha", "role": "admin", "department": None},
    ]
    for department in departments:
        roster.append(
            {"person": f"Lead {department}", "role": "department", "department": department}
        )
        roster.append(
            {"person": f"Crew {department}", "role": "worker", "department": department}
        )
    return roster


def notice_id(slug: str) -> str:
    return str(uuid.uuid5(NOTICE_NAMESPACE, f"https://nivaranos.local/hosted-demo/notice/{slug}"))


def notice_rows(water_reports: int) -> list[tuple[str, str, str, int]]:
    return [
        (
            notice_id("water-summary"),
            "Water supply reports in the district",
            f"{water_reports} reports in the training history belong to the Water Supply Department. Use C003 for a pipeline leak.",
            3600,
        ),
        (
            notice_id("follow-repair"),
            "How to follow a repair in your neighbourhood",
            "Open My Cases and choose your receipt. Review the progress timeline and any approved repair photos. If the issue remains, use the dispute option on the receipt.",
            600,
        ),
        (
            notice_id("keep-receipt"),
            "Keep your private receipt code safe",
            "Use your private code to track a protected report. Keep it separate from public comments and photographs.",
            7200,
        ),
        (
            notice_id("useful-location"),
            "Add a useful location to your report",
            "Include a landmark and written address. Check the map pin before sending.",
            10800,
        ),
    ]


def read_existing_secrets(path: Path, project_ref: str) -> dict:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        die(f"existing secret file is unreadable or invalid JSON: {path}")
    if not isinstance(data, dict):
        die(f"existing secret file has unexpected shape: {path}")
    existing_project = data.get("project_ref")
    if existing_project and existing_project != project_ref:
        die(
            "secret file belongs to a different project; use --secret-file or --rotate "
            "with a new path"
        )
    return data


def profile_complete(profile: "asyncpg.Record | None") -> bool:
    return bool(
        profile
        and (profile["display_name"] or "").strip()
        and (profile["surname"] or "").strip()
        and (profile["taluka"] or "").strip()
        and (profile["locality"] or "").strip()
        and len((profile["address"] or "").strip()) >= 4
        and re.fullmatch(r"[6-9][0-9]{9}", (profile["phone"] or "").strip())
    )


def write_private_json(path: Path, payload: dict) -> None:
    parent = path.parent
    default_parent = DEFAULT_SECRET_FILE.parent
    parent_existed = parent.exists()
    parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not parent_existed or parent.resolve() == default_parent.resolve():
        os.chmod(parent, 0o700)
    fd, tmp_name = tempfile.mkstemp(prefix=".hosted-demo-", suffix=".json", dir=str(parent))
    tmp_path = Path(tmp_name)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
        os.chmod(path, 0o600)
    except BaseException:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


async def ensure_schema(conn: "asyncpg.Connection") -> None:
    for table in REQUIRED_TABLES:
        exists = await conn.fetchval(
            "select to_regclass($1) is not null", f"public.{table}"
        )
        if not exists:
            die(
                f"missing table public.{table}; apply all supabase/migrations/*.sql "
                "before provisioning"
            )
    for function in REQUIRED_FUNCTIONS:
        exists = await conn.fetchval(
            "select to_regprocedure($1) is not null", f"public.{function}"
        )
        if not exists:
            die(
                f"missing function public.{function}; apply all supabase/migrations/*.sql "
                "before provisioning"
            )
    columns = await conn.fetch(
        """
        select table_name, column_name
        from information_schema.columns
        where table_schema='public'
          and (table_name, column_name) in (
            ('resolution_members','auth_user_id'),
            ('resolution_members','revoked_at'),
            ('resolution_members','valid_from'),
            ('resolution_members','valid_until'),
            ('resolution_cases','community_key'),
            ('citizen_profiles','surname'),
            ('citizen_profiles','address'),
            ('citizen_profiles','phone')
          )
        """
    )
    present = {(row["table_name"], row["column_name"]) for row in columns}
    required = {
        ("resolution_members", "auth_user_id"),
        ("resolution_members", "revoked_at"),
        ("resolution_members", "valid_from"),
        ("resolution_members", "valid_until"),
        ("resolution_cases", "community_key"),
        ("citizen_profiles", "surname"),
        ("citizen_profiles", "address"),
        ("citizen_profiles", "phone"),
    }
    missing = sorted(required - present)
    if missing:
        die(f"missing expected columns (latest migrations not applied): {missing}")


async def run(args: argparse.Namespace) -> None:
    env = load_env(Path(args.env_file))
    raw_dsn = env.get("DATABASE_URL", "").strip()
    supabase_url = env.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    if not raw_dsn or not supabase_url:
        die(".env.local must define DATABASE_URL and NEXT_PUBLIC_SUPABASE_URL")
    parsed_dsn = urlparse(raw_dsn)
    if parsed_dsn.scheme not in ("postgres", "postgresql") or not parsed_dsn.hostname:
        die("DATABASE_URL is not a valid postgresql URL")
    project_ref = (urlparse(supabase_url).hostname or "").split(".")[0]
    dsn_parts = set(parsed_dsn.hostname.split(".")) | set((parsed_dsn.username or "").split("."))
    if not project_ref or project_ref not in dsn_parts:
        die("DATABASE_URL does not match the NEXT_PUBLIC_SUPABASE_URL project")

    fixture_ids, receipt_ids = load_fixture_data()
    departments = expected_departments()
    roster = expected_roster(departments)
    secret_path = Path(args.secret_file)

    connector = lambda: asyncpg.connect(  # noqa: E731
        raw_dsn,
        ssl="require",
        timeout=15,
        statement_cache_size=0,
        command_timeout=60,
    )
    try:
        conn = await connector()
    except Exception as exc:
        die(
            "could not connect to hosted database: "
            + safe_error(exc, [raw_dsn, parsed_dsn.password or ""])
        )

    try:
        await ensure_schema(conn)
        auth_schema_exists = bool(
            await conn.fetchval("select to_regclass('auth.users') is not null")
        )
        await conn.execute("begin")
        try:
            # Verify the verified CSV fixtures are present and belong to SYNTHETIC_DEMO.
            fixture_rows = await conn.fetch(
                """
                select grievance_id, data_origin
                from grievances
                where grievance_id = any($1::text[])
                """,
                fixture_ids,
            )
            found = {row["grievance_id"]: row["data_origin"] for row in fixture_rows}
            missing_ids = [item for item in fixture_ids if item not in found]
            if missing_ids:
                die(
                    f"{len(missing_ids)} verified seed grievances are missing "
                    f"(for example {missing_ids[0]}); run npm run seed:csv first"
                )
            wrong_origin = [
                item for item in fixture_ids if found.get(item) != "SYNTHETIC_DEMO"
            ]
            if wrong_origin:
                die(
                    f"{len(wrong_origin)} verified seed grievances are not SYNTHETIC_DEMO "
                    f"(for example {wrong_origin[0]})"
                )

            db_departments = {
                row["department_id"]
                for row in await conn.fetch("select department_id from departments")
            }
            missing_departments = [item for item in departments if item not in db_departments]
            if missing_departments:
                die(f"departments missing from database: {missing_departments[:5]}")

            member_rows = await conn.fetch(
                """
                select id::text, person, role, department, district, clearance, active,
                       valid_from, valid_until, credential, auth_user_id::text, revoked_at
                from resolution_members
                where district='Nanded'
                order by person, role, coalesce(department, '')
                """
            )
            by_key: dict[tuple[str, str, str | None], dict] = {}
            for row in member_rows:
                key = (row["person"], row["role"], row["department"])
                if key in by_key:
                    die(f"duplicate Nanded resolution member for {key[0]}")
                by_key[key] = dict(row)

            selected_members: list[dict] = []
            missing_members: list[str] = []
            linked_members: list[str] = []
            for item in roster:
                key = (item["person"], item["role"], item["department"])
                row = by_key.get(key)
                if not row:
                    missing_members.append(
                        f"{item['person']} ({item['role']}"
                        + (f", {item['department']}" if item["department"] else "")
                        + ")"
                    )
                    continue
                if row["auth_user_id"]:
                    linked_members.append(item["person"])
                selected_members.append(row)
            if missing_members:
                die(
                    "resolution roster is incomplete; missing: "
                    + "; ".join(missing_members[:8])
                )
            if linked_members:
                die(
                    "refusing to rotate credentials for Supabase-Auth-linked staff: "
                    + ", ".join(linked_members[:8])
                )

            # Resolve the demo citizen owner from an existing profile / auth user.
            if args.citizen:
                try:
                    owner_id = str(uuid.UUID(args.citizen))
                except ValueError:
                    die("--citizen must be a UUID")
                profile = await conn.fetchrow(
                    """
                    select owner_id::text, display_name, surname, taluka, locality, address, phone
                    from citizen_profiles where owner_id=$1::uuid
                    """,
                    owner_id,
                )
                if auth_schema_exists:
                    exists = await conn.fetchval(
                        "select exists(select 1 from auth.users where id=$1::uuid)",
                        owner_id,
                    )
                    if not exists:
                        die("--citizen UUID does not exist in auth.users")
            else:
                profiles = await conn.fetch(
                    """
                    select owner_id::text, display_name, surname, taluka, locality, address, phone
                    from citizen_profiles order by owner_id
                    """
                )
                if len(profiles) == 0:
                    die(
                        "no citizen_profiles row exists; sign in once as the demo citizen "
                        "or pass --citizen <auth-user-uuid>"
                    )
                if len(profiles) > 1:
                    die(
                        "multiple citizen_profiles rows exist; pass --citizen <auth-user-uuid>"
                    )
                profile = profiles[0]
                owner_id = profile["owner_id"]
                if auth_schema_exists:
                    exists = await conn.fetchval(
                        "select exists(select 1 from auth.users where id=$1::uuid)",
                        owner_id,
                    )
                    if not exists:
                        die(
                            "existing citizen profile has no auth.users row; "
                            "pass a valid --citizen UUID"
                        )

            # Credential plan: preserve matching codes unless --rotate was requested.
            existing = read_existing_secrets(secret_path, project_ref)
            if args.rotate:
                existing = {}
            old_codes = existing.get("resolution_codes")
            if not isinstance(old_codes, dict):
                old_codes = {}
            codes: dict[str, str] = {}
            rotated_ids: list[str] = []
            preserved_count = 0
            for row in selected_members:
                old_code = old_codes.get(row["id"])
                keep = (
                    not args.rotate
                    and isinstance(old_code, str)
                    and len(old_code) >= 32
                    and sha256_hex(old_code) == row["credential"]
                )
                if keep:
                    code = old_code
                    preserved_count += 1
                else:
                    code = secrets.token_hex(32)
                    rotated_ids.append(row["id"])
                codes[row["id"]] = code
            old_access = existing.get("resolution_demo_access")
            if (
                not args.rotate
                and isinstance(old_access, str)
                and re.fullmatch(r"[0-9]{8}", old_access)
            ):
                access = old_access
            else:
                access = str(secrets.randbelow(90_000_000) + 10_000_000)

            # Read-only plan counts before mutating.
            before_cases = await conn.fetchval(
                """
                select count(*) from resolution_cases c
                join grievances g on g.grievance_id=c.report
                where c.report=any($1::text[]) and g.data_origin='SYNTHETIC_DEMO'
                """,
                fixture_ids,
            )
            before_live_cases = await conn.fetchval(
                """
                select count(*) from resolution_cases c
                join grievances g on g.grievance_id=c.report
                where g.data_origin='LIVE'
                """,
            )
            owned_before = await conn.fetchval(
                """
                select count(*) from citizen_cases
                where citizen_id=$1::uuid and grievance_id = any($2::text[])
                """,
                owner_id,
                receipt_ids,
            )

            if args.dry_run:
                await conn.execute("rollback")
                print(f"Hosted demo validation succeeded for project {project_ref}.")
                print(f"Verified seed fixtures present: {len(fixture_ids)}")
                print(f"Resolution roster validated: {len(selected_members)} members")
                print(
                    f"Credentials: preserve {preserved_count}, would rotate {len(rotated_ids)}"
                )
                print(
                    f"Demo citizen: {owner_id} "
                    f"(profile row exists={profile is not None}; "
                    f"complete={profile_complete(profile)})"
                )
                print(
                    f"Resolution cases before: synthetic fixture {before_cases}, "
                    f"LIVE {before_live_cases}"
                )
                print(
                    f"Demo citizen receipt cases planned: {len(receipt_ids)} "
                    f"(existing owned: {owned_before})"
                )
                print(
                    "Fixtures planned: notices, discovery places/threshold, reviewers, "
                    "grants, collective staff, synthetic resolution cases/orders/events"
                )
                print(f"Secret file would be written privately: {secret_path} (mode 600)")
                print("Dry run: no database writes or secret-file writes were made.")
                return

            # ---------------------------------------------------------------
            # Mutations (single transaction).
            # ---------------------------------------------------------------
            await conn.execute(
                """
                update resolution_members m
                set active=true,
                    revoked_at=null,
                    valid_from=least(coalesce(m.valid_from, now()), now()),
                    valid_until=case
                      when m.valid_until is null or m.valid_until < now() + interval '30 days'
                      then now() + interval '90 days'
                      else m.valid_until end
                where m.id = any($1::uuid[])
                """,
                [row["id"] for row in selected_members],
            )
            if rotated_ids:
                await conn.executemany(
                    "update resolution_members set credential=$1 where id=$2::uuid",
                    [(sha256_hex(codes[member_id]), member_id) for member_id in rotated_ids],
                )
                await conn.execute(
                    "delete from resolution_sessions where member = any($1::uuid[])",
                    rotated_ids,
                )

            # Complete the existing/new demo citizen profile without overwriting valid fields.
            if profile is None:
                await conn.execute(
                    """
                    insert into citizen_profiles(
                      owner_id, display_name, surname, taluka, locality, address, phone
                    ) values ($1::uuid, 'Saras', 'Bari', 'Nanded', 'CIDCO',
                              'Demo House, CIDCO', '9000000000')
                    """,
                    owner_id,
                )
            else:
                display_name = (profile["display_name"] or "").strip() or "Saras"
                surname = (profile["surname"] or "").strip()
                if not surname:
                    parts = display_name.split()
                    surname = parts[-1][:60] if len(parts) > 1 else "Bari"
                taluka = (profile["taluka"] or "").strip()
                locality = (profile["locality"] or "").strip()
                if not taluka or not locality:
                    taluka, locality = "Nanded", "CIDCO"
                address = (profile["address"] or "").strip()
                if len(address) < 4:
                    address = "Demo House, CIDCO"
                phone = (profile["phone"] or "").strip()
                if not re.fullmatch(r"[6-9][0-9]{9}", phone):
                    phone = "9000000000"
                await conn.execute(
                    """
                    update citizen_profiles
                    set display_name=$2, surname=$3, taluka=$4, locality=$5,
                        address=$6, phone=$7
                    where owner_id=$1::uuid
                    """,
                    owner_id,
                    display_name[:60],
                    surname[:60],
                    taluka,
                    locality,
                    address,
                    phone,
                )
            completed_profile = await conn.fetchrow(
                """
                select display_name, surname, taluka, locality, address, phone
                from citizen_profiles where owner_id=$1::uuid
                """,
                owner_id,
            )
            complete = profile_complete(completed_profile)
            if not complete:
                raise RuntimeError("demo citizen profile did not become complete")

            # Synthetic resolution fixtures: deterministic job IDs, only for the
            # original CSV fixtures, never for LIVE cases or new demo intakes.
            await conn.execute(
                """
                create temp table demo_assignments on commit drop as
                with ranked as (
                  select g.grievance_id, g.department_id,
                         row_number() over(
                           partition by g.department_id order by g.grievance_id
                         ) as rn
                  from grievances g
                  where g.grievance_id = any($1::text[])
                    and g.data_origin='SYNTHETIC_DEMO'
                    and g.status='In Progress'
                )
                select grievance_id, department_id,
                  md5('nivaranos-hosted-demo-job:' || grievance_id)::uuid as job,
                  case rn % 4
                    when 1 then 'ALLOCATED'
                    when 2 then 'STARTED'
                    when 3 then 'ASSIGNED'
                    else 'ACKNOWLEDGED'
                  end as stage
                from ranked
                where not exists (
                  select 1 from resolution_cases c where c.report=ranked.grievance_id
                )
                """,
                fixture_ids,
            )
            orders_created = await conn.fetch(
                """
                insert into resolution_orders(id, department, district, worker, stage, created)
                select a.job, a.department_id, 'Nanded', m.id, a.stage,
                       coalesce(g.created_at, now())
                from demo_assignments a
                join grievances g on g.grievance_id=a.grievance_id
                join resolution_members m
                  on m.person='Crew ' || a.department_id
                 and m.role='worker'
                 and m.district='Nanded'
                where a.stage in ('ALLOCATED','STARTED')
                  and not exists (
                    select 1 from resolution_orders o where o.id=a.job
                  )
                on conflict (id) do nothing
                returning id
                """,
            )
            cases_created = await conn.fetch(
                """
                insert into resolution_cases(
                  report, district, stage, department, job, observed,
                  assigned_at, accepted_at, verified_at, closed_at,
                  public_note, response_hours, policy_version
                )
                select g.grievance_id, 'Nanded',
                  coalesce(
                    a.stage,
                    case g.status
                      when 'Submitted' then 'ROUTING'
                      when 'Resolved' then 'RESPONSE'
                      else 'CLOSED'
                    end
                  ),
                  case when g.status<>'Submitted' then g.department_id end,
                  o.id,
                  coalesce(g.created_at, now()),
                  case when g.status<>'Submitted' then g.created_at end,
                  case
                    when a.stage is not null and a.stage<>'ASSIGNED' then g.created_at
                  end,
                  g.resolution_date,
                  case when g.status='Closed' then g.resolution_date end,
                  case
                    when not (g.sensitive or g.identity_hiding) then g.resolution_text
                  end,
                  72, 1
                from grievances g
                left join demo_assignments a using(grievance_id)
                left join resolution_orders o on o.id=a.job
                where g.grievance_id = any($1::text[])
                  and g.data_origin='SYNTHETIC_DEMO'
                  and not exists (
                    select 1 from resolution_cases c where c.report=g.grievance_id
                  )
                on conflict (report) do nothing
                returning report
                """,
                fixture_ids,
            )
            events_created = await conn.fetch(
                """
                insert into resolution_events(
                  district, report, actor, action, stage, created, department, job
                )
                select c.district, c.report, 'CSV training', 'ENROLL', 'ROUTING',
                       c.observed, null, null::uuid
                from resolution_cases c
                join grievances g on g.grievance_id=c.report
                where c.report = any($1::text[])
                  and g.data_origin='SYNTHETIC_DEMO'
                  and not exists (
                    select 1 from resolution_events e
                    where e.report=c.report and e.action='ENROLL'
                      and e.actor='CSV training'
                  )
                union all
                select c.district, c.report, 'CSV training', 'IMPORT', c.stage,
                       coalesce(c.closed_at, c.verified_at, c.observed),
                       c.department, c.job
                from resolution_cases c
                join grievances g on g.grievance_id=c.report
                where c.report = any($1::text[])
                  and g.data_origin='SYNTHETIC_DEMO'
                  and c.stage<>'ROUTING'
                  and not exists (
                    select 1 from resolution_events e
                    where e.report=c.report and e.action='IMPORT'
                      and e.actor='CSV training'
                  )
                returning id
                """,
                fixture_ids,
            )

            # Village notices (deterministic IDs, refreshed only if expired/unpublished).
            water_reports = await conn.fetchval(
                """
                select count(*) from grievances
                where grievance_id = any($1::text[])
                  and department_id='D002'
                  and not sensitive and not identity_hiding
                """,
                fixture_ids,
            )
            for item_id, title, body, age_seconds in notice_rows(int(water_reports)):
                await conn.execute(
                    """
                    insert into village_items(
                      id, author, taluka, locality, kind, office, content,
                      starts, ends, state
                    )
                    values ($1::uuid, $2::uuid, 'Nanded', 'CIDCO', 'notice',
                            'Nanded training office',
                            jsonb_build_object('lang','en','title',$3::text,'body',$4::text),
                            now() - make_interval(secs => $5::double precision),
                            now() + interval '30 days', 'published')
                    on conflict (id) do update
                    set content=excluded.content,
                        starts=excluded.starts,
                        ends=excluded.ends,
                        state='published',
                        changed=clock_timestamp(),
                        version=village_items.version + 1
                    where village_items.state<>'published' or village_items.ends<=now()
                    """,
                    item_id,
                    RESIDENT_REVIEWER,
                    title,
                    body,
                    age_seconds,
                )

            await conn.execute(
                """
                insert into discovery_places(locality, lat, lng)
                values ('CIDCO', 19.12, 77.30), ('Taroda', 19.16, 77.29)
                on conflict (locality) do nothing;
                """
            )
            await conn.execute(
                """
                insert into discovery_threshold(pilot, minimum)
                values (true, 3)
                on conflict (pilot) do nothing;
                """
            )

            await conn.execute(
                f"""
                insert into residence_reviewers(reviewer, taluka, valid_until)
                values ($1::uuid, 'Nanded', {HORIZON})
                on conflict (reviewer, taluka) do update
                set valid_until=greatest(
                  residence_reviewers.valid_until, excluded.valid_until
                );
                """,
                RESIDENT_REVIEWER,
            )
            await conn.execute(
                f"""
                insert into issue_reviewers(reviewer, department_id, taluka, valid_until)
                values ($1::uuid, 'D002', 'Nanded', {HORIZON})
                on conflict (reviewer, department_id, taluka) do update
                set valid_until=greatest(
                  issue_reviewers.valid_until, excluded.valid_until
                );
                """,
                RESIDENT_REVIEWER,
            )
            await conn.execute(
                f"""
                insert into village_grants(actor, taluka, locality, duty, office, expires)
                values
                  ($1::uuid, 'Nanded', 'CIDCO', 'moderate',
                   'Training review office', {HORIZON}),
                  ($2::uuid, 'Nanded', 'CIDCO', 'publish',
                   'Training district office', {HORIZON})
                on conflict (actor, taluka, locality, duty) do update
                set expires=greatest(village_grants.expires, excluded.expires);
                """,
                RESIDENT_REVIEWER,
                PUBLISHER,
            )
            await conn.execute(
                f"""
                insert into collective_staff(actor, locality, department, duty, expires)
                values ($1::uuid, 'CIDCO', 'D002', 'officer', {HORIZON})
                on conflict (actor, locality, department, duty) do update
                set expires=greatest(collective_staff.expires, excluded.expires);
                """,
                RESIDENT_REVIEWER,
            )

            linked_cases = await conn.fetch(
                """
                insert into citizen_cases(grievance_id, citizen_id)
                select g.grievance_id, $1::uuid
                from grievances g
                where g.grievance_id = any($2::text[])
                  and g.data_origin='SYNTHETIC_DEMO'
                  and not g.sensitive and not g.identity_hiding
                on conflict (grievance_id) do nothing
                returning grievance_id
                """,
                owner_id,
                receipt_ids,
            )
            owned_cases = await conn.fetchval(
                """
                select count(*) from citizen_cases
                where citizen_id=$1::uuid and grievance_id = any($2::text[])
                """,
                owner_id,
                receipt_ids,
            )

            # Confirm LIVE preservation invariants inside the transaction.
            live_cases_after = await conn.fetchval(
                """
                select count(*) from resolution_cases c
                join grievances g on g.grievance_id=c.report
                where g.data_origin='LIVE'
                """
            )
            if live_cases_after != before_live_cases:
                raise RuntimeError("LIVE resolution case count changed unexpectedly")
            await conn.execute("commit")
        except BaseException:
            await conn.execute("rollback")
            raise

        payload = {
            "version": 1,
            "project_ref": project_ref,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "resolution_local_resident": owner_id,
            "resolution_demo_access": access,
            "resolution_members": [
                {
                    "id": row["id"],
                    "person": row["person"],
                    "role": row["role"],
                    "department": row["department"],
                    "active": True,
                    "clearance": bool(row["clearance"]),
                    "district": "Nanded",
                }
                for row in selected_members
            ],
            "resolution_codes": codes,
        }
        write_private_json(secret_path, payload)

        print(f"Provisioned hosted demo data for project {project_ref}.")
        print(
            f"Resolution fixtures inserted: {len(orders_created)} orders, "
            f"{len(cases_created)} cases, {len(events_created)} events"
        )
        print(
            f"Staff credentials: rotated {len(rotated_ids)}, "
            f"preserved {preserved_count} (total {len(selected_members)})"
        )
        print(
            f"Demo citizen: {owner_id}; linked receipt cases "
            f"{owned_cases}/{len(receipt_ids)}"
        )
        print("Notices, discovery places/threshold, reviewers, grants, collective staff ensured.")
        print(
            f"Private secret file written: {secret_path} (mode 600; values not printed)"
        )
        print(
            "Next: run `npm run aws:secret` to apply RESOLUTION_MEMBERS, "
            "RESOLUTION_CODES, RESOLUTION_DEMO_ACCESS and RESOLUTION_LOCAL_RESIDENT "
            "from that file to the private Kubernetes Secret; never commit or log them."
        )
    except SystemExit:
        raise
    except Exception as exc:
        die(safe_error(exc, [raw_dsn, parsed_dsn.password or ""]))
    finally:
        try:
            await asyncio.wait_for(conn.close(), timeout=5)
        except BaseException:
            try:
                conn.terminate()
            except BaseException:
                pass


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Seed hosted-demo fixtures derived from scripts/seed-city.ts and provision "
            "private staff credentials into a mode-600 local file."
        )
    )
    parser.add_argument(
        "--env-file",
        default=str(DEFAULT_ENV_FILE),
        help="environment file with DATABASE_URL and NEXT_PUBLIC_SUPABASE_URL (default: .env.local)",
    )
    parser.add_argument(
        "--secret-file",
        default=str(DEFAULT_SECRET_FILE),
        help="private JSON output path (default: ~/.local/share/nivaranos/hosted-demo-secrets.json)",
    )
    parser.add_argument(
        "--citizen",
        default=os.environ.get("RESOLUTION_LOCAL_RESIDENT") or None,
        help="existing auth.users UUID for the complete demo citizen profile",
    )
    parser.add_argument(
        "--rotate",
        action="store_true",
        help="force new member credentials and presenter code even if the private file matches",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="validate and report the plan without writing the database or secret file",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
