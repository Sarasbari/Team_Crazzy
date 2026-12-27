#!/usr/bin/env bash
# Create/update the private Kubernetes Secret `nivaran-app-secrets` from the
# local env file and hosted-demo credentials, without printing secret values.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

usage() {
  cat >&2 <<'EOF'
Usage: npm run aws:secret [-- --dry-run] [--env-file PATH] [--hosted-demo-secrets PATH]

Reads secrets from .env.local (or ENV_FILE) and, when hosted-demo mode is
enabled, the four hosted-demo values from the private JSON written by
scripts/provision-hosted-demo.py (or RESOLUTION_* values in the env file).
Applies Secret nivaran/nivaran-app-secrets and restarts the Deployment when
it already exists. Never prints secret values.

Environment overrides:
  DRY_RUN=1   validate and print a redacted summary only
  SKIP_HOSTED_DEMO=1  ignore hosted-demo JSON/env values (production staff auth)
EOF
}

SECRET_FILE="${NIVARAN_HOSTED_DEMO_SECRET_FILE:-${HOME}/.local/share/nivaranos/hosted-demo-secrets.json}"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --env-file)
      [ $# -ge 2 ] || die "--env-file needs a path"
      ENV_FILE="$2"
      shift
      ;;
    --env-file=*) ENV_FILE="${1#*=}" ;;
    --hosted-demo-secrets)
      [ $# -ge 2 ] || die "--hosted-demo-secrets needs a path"
      SECRET_FILE="$2"
      shift
      ;;
    --hosted-demo-secrets=*) SECRET_FILE="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
  shift
done

ENV_FILE="${ENV_FILE:-${DEFAULT_ENV_FILE}}"
[ -f "${ENV_FILE}" ] || die "env file not found: ${ENV_FILE}"
require_cmd python3

HOSTED_ARGS=()
if [ "${SKIP_HOSTED_DEMO:-0}" = "1" ]; then
  HOSTED_ARGS=(--no-hosted-demo)
else
  training="$(setting RESOLUTION_TRAINING "hosted-demo" "${ENV_FILE}")"
  hosted="$(setting NIVARAN_HOSTED_DEMO "true" "${ENV_FILE}")"
  if [ "${training}" = "hosted-demo" ] && [ "${hosted}" = "true" ]; then
    HOSTED_ARGS=(--hosted-demo --hosted-demo-secrets "${SECRET_FILE}")
  else
    HOSTED_ARGS=(--no-hosted-demo)
  fi
fi

COMMON_PY_ARGS=(--env-file "${ENV_FILE}" --namespace "${NAMESPACE}")
if [ "${DRY_RUN:-0}" = "1" ]; then
  python3 "${SCRIPT_DIR}/render-secret.py" "${COMMON_PY_ARGS[@]}" "${HOSTED_ARGS[@]}" --dry-run
  log "Dry run complete; Secret was not applied."
  exit 0
fi

require_cmd aws
require_aws_identity
STATUS="$(cluster_status)"
if [ "${STATUS}" != "ACTIVE" ]; then
  die "EKS cluster ${CLUSTER_NAME} is not ACTIVE (status: ${STATUS}). Run npm run aws:up first."
fi
require_cmd kubectl
configure_kubeconfig

kubectl create namespace "${NAMESPACE}" --dry-run=client -o yaml | kubectl apply -f - >/dev/null

# Render directly into kubectl's stdin as JSON so secrets never touch disk or argv.
python3 "${SCRIPT_DIR}/render-secret.py" "${COMMON_PY_ARGS[@]}" "${HOSTED_ARGS[@]}" \
  | kubectl apply -f - >/dev/null

log "Applied Secret ${NAMESPACE}/nivaran-app-secrets."

if kubectl -n "${NAMESPACE}" get deployment nivaran-app >/dev/null 2>&1; then
  log "Restarting Deployment ${NAMESPACE}/nivaran-app so pods load the updated Secret..."
  kubectl -n "${NAMESPACE}" rollout restart deployment/nivaran-app >/dev/null
  kubectl -n "${NAMESPACE}" rollout status deployment/nivaran-app --timeout=180s >/dev/null
  log "Deployment restarted."
else
  log "Deployment ${NAMESPACE}/nivaran-app not present yet; it will load the Secret when applied."
fi
