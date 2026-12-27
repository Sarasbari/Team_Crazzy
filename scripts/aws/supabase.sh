#!/usr/bin/env bash
# Apply the idempotent Supabase migrations via DATABASE_URL, and optionally seed
# the verified CSV dataset and provision hosted-demo fixtures/credentials.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

usage() {
  cat >&2 <<'EOF'
Usage: npm run aws:supabase -- [options]

Options:
  --dry-run               validate config/connection and list actions; change nothing
  --extensions            also apply supabase/migrations_pg_extensions/ (PostGIS)
  --seed                  after migrations run `npm run seed:csv` (uses .env.local)
  --provision             after migrations run hosted-demo provisioning
  --rotate                with --provision: rotate demo credentials and sessions
  --citizen UUID          with --provision: demo citizen auth.users UUID
  --secret-file PATH      with --provision: private hosted-demo JSON output path
  --env-file PATH         env file (default: .env.local)
  -h, --help              show this help

Examples:
  npm run aws:supabase
  npm run aws:supabase -- --dry-run
  npm run aws:supabase -- --extensions
  npm run aws:supabase -- --seed --provision
EOF
}

ENV_FILE="${ENV_FILE:-${DEFAULT_ENV_FILE}}"
DRY_RUN=0
EXTENSIONS=0
SEED=0
PROVISION=0
ROTATE=0
CITIZEN=""
SECRET_FILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --extensions|--with-extensions) EXTENSIONS=1 ;;
    --seed) SEED=1 ;;
    --provision) PROVISION=1 ;;
    --rotate) ROTATE=1 ;;
    --env-file)
      [ $# -ge 2 ] || die "--env-file needs a path"
      ENV_FILE="$2"
      shift
      ;;
    --env-file=*) ENV_FILE="${1#*=}" ;;
    --citizen)
      [ $# -ge 2 ] || die "--citizen needs a UUID"
      CITIZEN="$2"
      shift
      ;;
    --citizen=*) CITIZEN="${1#*=}" ;;
    --secret-file)
      [ $# -ge 2 ] || die "--secret-file needs a path"
      SECRET_FILE="$2"
      shift
      ;;
    --secret-file=*) SECRET_FILE="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
  shift
done

[ -f "${ENV_FILE}" ] || die "env file not found: ${ENV_FILE}"
require_cmd uv
if [ "${SEED}" = "1" ] && [ "${ENV_FILE}" != "${REPO_ROOT}/.env.local" ]; then
  die "--seed runs npm run seed:csv, which reads .env.local; use the default env file with --seed"
fi
if [ "${ROTATE}" = "1" ] && [ "${PROVISION}" != "1" ]; then
  die "--rotate requires --provision"
fi

MIGRATE_ARGS=(--env-file "${ENV_FILE}")
[ "${EXTENSIONS}" = "1" ] && MIGRATE_ARGS+=(--extensions)
[ "${DRY_RUN}" = "1" ] && MIGRATE_ARGS+=(--dry-run)

log "Running Supabase SQL migrations (DATABASE_URL from ${ENV_FILE})..."
uv run --with asyncpg python "${SCRIPT_DIR}/supabase-migrate.py" "${MIGRATE_ARGS[@]}"

if [ "${SEED}" = "1" ]; then
  if [ "${DRY_RUN}" = "1" ]; then
    log "Dry run: would run npm run seed:csv (verified 800-row dataset)."
    npm run seed:csv -- --dry-run
  else
    log "Seeding verified CSV dataset via Supabase REST..."
    npm run seed:csv
    log "Seed complete. Optional: npm run seed:embeddings (uses GEMINI_API_KEY)."
  fi
fi

if [ "${PROVISION}" = "1" ]; then
  PROV_ARGS=(--env-file "${ENV_FILE}")
  [ "${DRY_RUN}" = "1" ] && PROV_ARGS+=(--dry-run)
  [ "${ROTATE}" = "1" ] && PROV_ARGS+=(--rotate)
  [ -n "${CITIZEN}" ] && PROV_ARGS+=(--citizen "${CITIZEN}")
  [ -n "${SECRET_FILE}" ] && PROV_ARGS+=(--secret-file "${SECRET_FILE}")
  log "Running hosted-demo fixture/credential provisioning..."
  uv run --with asyncpg python "${REPO_ROOT}/scripts/provision-hosted-demo.py" "${PROV_ARGS[@]}"
fi

if [ "${DRY_RUN}" = "1" ]; then
  log "Dry run complete; no database changes were made."
else
  log "Supabase step complete."
  if [ "${PROVISION}" != "1" ]; then
    log "Next if needed: npm run seed:csv, then npm run aws:supabase -- --provision"
  fi
fi
