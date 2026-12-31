"""Small stdlib helpers shared by the AWS deployment scripts."""

from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import urlparse


def load_env_file(path: Path) -> dict[str, str]:
    """Parse KEY=VALUE lines without executing shell syntax."""
    if not path.exists():
        return {}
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


def setting(env: dict[str, str], key: str, default: str = "") -> str:
    """Return process env first, then the env file, then default.

    Presence matters: an explicitly empty value in either source is returned as
    empty instead of falling back to the default.
    """
    if key in os.environ:
        return os.environ[key].strip()
    if key in env:
        return env[key].strip()
    return default


def hosted_demo_enabled(env: dict[str, str]) -> bool:
    """Mirror the app's explicit two-flag hosted-demo gate.

    The checked-in Kubernetes ConfigMap defaults to hosted-demo for the
    hackathon, so missing keys use the same defaults; explicit false/empty
    values in the environment file disable the mode.
    """
    training = setting(env, "RESOLUTION_TRAINING", "hosted-demo")
    hosted = setting(env, "NIVARAN_HOSTED_DEMO", "true")
    return training == "hosted-demo" and hosted == "true"


def validate_postgres_url(raw_dsn: str) -> tuple[str, str]:
    parsed = urlparse(raw_dsn)
    if parsed.scheme not in ("postgres", "postgresql") or not parsed.hostname:
        raise ValueError("DATABASE_URL is not a valid postgresql URL")
    return parsed.hostname, parsed.username or ""


def validate_dsn_matches_supabase(raw_dsn: str, supabase_url: str) -> None:
    """Refuse to mutate a different project than NEXT_PUBLIC_SUPABASE_URL.

    Loopback/local Postgres is allowed for disposable local tests.
    """
    host, username = validate_postgres_url(raw_dsn)
    if host in ("localhost", "127.0.0.1", "::1"):
        return
    parsed_public = urlparse(supabase_url)
    project_ref = (parsed_public.hostname or "").split(".")[0]
    dsn_parts = set(host.split(".")) | set(username.split("."))
    if not project_ref or project_ref not in dsn_parts:
        raise ValueError(
            "DATABASE_URL does not match the NEXT_PUBLIC_SUPABASE_URL project"
        )
