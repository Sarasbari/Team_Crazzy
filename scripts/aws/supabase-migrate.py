#!/usr/bin/env python3
"""Apply the idempotent NivaranOS Supabase SQL migrations via DATABASE_URL.

Portable migrations live in supabase/migrations/ and are safe to re-run. The
PostGIS extension-only SQL in supabase/migrations_pg_extensions/ is applied only
with --extensions. Never prints the connection string or secret values.

Usage:
  uv run --with asyncpg python scripts/aws/supabase-migrate.py --dry-run
  uv run --with asyncpg python scripts/aws/supabase-migrate.py
  uv run --with asyncpg python scripts/aws/supabase-migrate.py --extensions
"""

from __future__ import annotations

import argparse
import asyncio
import os
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from envfile import (
    load_env_file,
    setting,
    validate_dsn_matches_supabase,
    validate_postgres_url,
)

try:
    import asyncpg
except ImportError:
    sys.stderr.write(
        "asyncpg is required. Run with: "
        "uv run --with asyncpg python scripts/aws/supabase-migrate.py\n"
    )
    raise SystemExit(2)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
MIGRATIONS_DIR = REPO_ROOT / "supabase" / "migrations"
EXTENSIONS_DIR = REPO_ROOT / "supabase" / "migrations_pg_extensions"
ADVISORY_LOCK_KEY = 0x4E49564152414E4F
REQUIRED_TABLES = (
    "grievances",
    "departments",
    "category_master",
    "resolution_members",
    "resolution_orders",
    "resolution_cases",
    "resolution_events",
    "citizen_profiles",
    "citizen_cases",
    "village_items",
    "discovery_places",
    "resolution_sessions",
)
REQUIRED_EXTENSIONS = ("vector", "pgcrypto", "pg_trgm")


def die(message: str) -> "NoReturn":
    sys.stderr.write(f"[supabase] ERROR: {message}\n")
    raise SystemExit(1)


def safe_error(exc: BaseException, raw_dsn: str, password: str) -> str:
    text = str(exc)
    for value in (raw_dsn, password, unquote(password) if password else ""):
        if value:
            text = text.replace(value, "<redacted>")
    text = " ".join(text.split())
    return f"{type(exc).__name__}: {text[:240]}"


def resolve_ssl(raw_dsn: str):
    query = parse_qs(urlparse(raw_dsn).query)
    raw_mode = query.get("sslmode", [os.environ.get("DATABASE_SSLMODE", "require")])[0]
    mode = (raw_mode or "require").strip().lower()
    if mode == "disable":
        return False
    if mode in ("require", "verify-ca", "verify-full"):
        return mode
    if mode in ("prefer", "allow"):
        return True
    die("sslmode must be one of disable, require, verify-ca, verify-full")


def migration_files(include_extensions: bool) -> list[Path]:
    if not MIGRATIONS_DIR.is_dir():
        die(f"missing migrations directory: {MIGRATIONS_DIR}")
    files = sorted(path for path in MIGRATIONS_DIR.glob("*.sql") if path.is_file())
    if not files:
        die(f"no .sql migrations found in {MIGRATIONS_DIR}")
    if include_extensions:
        if not EXTENSIONS_DIR.is_dir():
            die(f"missing extension migrations directory: {EXTENSIONS_DIR}")
        ext_files = sorted(
            path for path in EXTENSIONS_DIR.glob("*.sql") if path.is_file()
        )
        if not ext_files:
            die(f"no extension .sql migrations found in {EXTENSIONS_DIR}")
        files.extend(ext_files)
    return files


async def run(args: argparse.Namespace) -> None:
    env_path = Path(args.env_file)
    if not env_path.exists():
        die(f"env file not found: {env_path}")
    env = load_env_file(env_path)
    raw_dsn = setting(env, "DATABASE_URL")
    supabase_url = setting(env, "NEXT_PUBLIC_SUPABASE_URL")
    if not raw_dsn or not supabase_url:
        die("DATABASE_URL and NEXT_PUBLIC_SUPABASE_URL must be set in the env file")
    try:
        validate_postgres_url(raw_dsn)
        validate_dsn_matches_supabase(raw_dsn, supabase_url)
    except ValueError as exc:
        die(str(exc))
    password = urlparse(raw_dsn).password or ""
    port_files = migration_files(args.extensions)

    if args.dry_run:
        print(
            f"Dry run: would apply {len(port_files)} SQL migration file(s) "
            f"({len(list(MIGRATIONS_DIR.glob('*.sql')))} portable"
            + (", extension-only included" if args.extensions else ", extension-only skipped")
            + ")."
        )
        for path in port_files:
            print(f"  {path.relative_to(REPO_ROOT)}")
    else:
        print(f"Applying {len(port_files)} SQL migration file(s) via DATABASE_URL...")

    conn = None
    try:
        conn = await asyncpg.connect(
            raw_dsn,
            ssl=resolve_ssl(raw_dsn),
            timeout=15,
            statement_cache_size=0,
            command_timeout=180,
        )
        if args.dry_run:
            version = await conn.fetchval("select version()")
            print("Connection OK: " + str(version).split(",")[0])
            return

        await conn.execute("select pg_advisory_lock($1::bigint)", ADVISORY_LOCK_KEY)
        try:
            # Supabase pre-creates these API roles; generic Postgres may not.
            # Hosted Supabase already has them, so this is a no-op there.
            async with conn.transaction():
                await conn.execute(
                    """
                    DO $$
                    BEGIN
                      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                        CREATE ROLE anon NOLOGIN NOINHERIT;
                      END IF;
                      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                        CREATE ROLE authenticated NOLOGIN NOINHERIT;
                      END IF;
                    END $$;
                    """
                )
            for path in port_files:
                relative = path.relative_to(REPO_ROOT)
                sql = path.read_text(encoding="utf-8")
                try:
                    async with conn.transaction():
                        await conn.execute(sql)
                except Exception as exc:
                    die(
                        f"migration failed at {relative}: "
                        + safe_error(exc, raw_dsn, password)
                    )
                print(f"  applied {relative}")

            public_tables = await conn.fetchval(
                """
                select count(*)
                from information_schema.tables
                where table_schema='public' and table_type='BASE TABLE'
                """
            )
            installed_ext = {
                row["extname"]
                for row in await conn.fetch(
                    "select extname from pg_extension where extname = any($1::text[])",
                    list(REQUIRED_EXTENSIONS),
                )
            }
            missing_ext = sorted(set(REQUIRED_EXTENSIONS) - installed_ext)
            if missing_ext:
                die("required extensions missing after migrate: " + ", ".join(missing_ext))

            present = {
                row["table_name"]
                for row in await conn.fetch(
                    """
                    select table_name
                    from information_schema.tables
                    where table_schema='public' and table_type='BASE TABLE'
                      and table_name = any($1::text[])
                    """,
                    list(REQUIRED_TABLES),
                )
            }
            missing_tables = sorted(set(REQUIRED_TABLES) - present)
            if missing_tables:
                die(
                    "required tables missing after migrate: "
                    + ", ".join(missing_tables)
                )
            print(
                f"Migrations complete: {len(port_files)} file(s) applied; "
                f"public base tables: {public_tables}; required extensions present."
            )
            if not args.extensions:
                print(
                    "PostGIS extension-only SQL was skipped; pass --extensions "
                    "if the database supports PostGIS."
                )
        finally:
            try:
                await conn.execute("select pg_advisory_unlock($1::bigint)", ADVISORY_LOCK_KEY)
            except Exception:
                pass
    except SystemExit:
        raise
    except Exception as exc:
        die("database operation failed: " + safe_error(exc, raw_dsn, password))
    finally:
        if conn is not None:
            try:
                await asyncio.wait_for(conn.close(), timeout=5)
            except BaseException:
                try:
                    conn.terminate()
                except BaseException:
                    pass


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--env-file",
        default=".env.local",
        help="env file with DATABASE_URL and NEXT_PUBLIC_SUPABASE_URL (default: .env.local)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="validate connection and print files without applying SQL",
    )
    parser.add_argument(
        "--extensions",
        action="store_true",
        help="also apply supabase/migrations_pg_extensions/*.sql (PostGIS)",
    )
    return parser.parse_args()


def main() -> None:
    asyncio.run(run(parse_args()))


if __name__ == "__main__":
    main()
