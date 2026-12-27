#!/usr/bin/env bash
# Render and apply the NivaranOS Kubernetes manifests, including the ALB Ingress.
# With no domain/certificate the Ingress is HTTP-only on the raw ALB DNS name
# (dev/demo mode); set ALB_HOST + ALB_CERT_ARN (or ACM_CERTIFICATE_ARN) for HTTPS.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

usage() {
  cat >&2 <<'EOF'
Usage: npm run aws:alb [-- --dry-run] [--skip-wait] [--env-file PATH]

Applies ConfigMap, Deployment, Service, Ingress (ALB), HPA, PDB, and CronJob.
Requires the EKS cluster from `npm run aws:up`, an image from `npm run aws:image`,
and the Secret from `npm run aws:secret`.

Environment:
  IMAGE=...            image URI (default: last immutable digest from aws:image)
  IMAGE_TAG=...        alternatively use <ECR_URI>:<tag>
  ALB_MODE=auto|http|https   default auto (HTTPS when host + cert are set)
  ALB_HOST=app.example.com   required for HTTPS
  ALB_CERT_ARN=arn:aws:acm:...   required for HTTPS
  ALB_WAIT_SECONDS=600 timeout waiting for ALB DNS
  DRY_RUN=1 / --dry-run       render and validate locally without applying
  SKIP_WAIT=1 / --skip-wait   do not wait for rollout/ALB assignment
EOF
}

ENV_FILE="${ENV_FILE:-${DEFAULT_ENV_FILE}}"
SKIP_WAIT="${SKIP_WAIT:-0}"
ALB_WAIT_SECONDS="${ALB_WAIT_SECONDS:-600}"
case "${ALB_WAIT_SECONDS}" in
  ''|*[!0-9]*) die "ALB_WAIT_SECONDS must be a non-negative integer" ;;
esac

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --skip-wait) SKIP_WAIT=1 ;;
    --env-file)
      [ $# -ge 2 ] || die "--env-file needs a path"
      ENV_FILE="$2"
      shift
      ;;
    --env-file=*) ENV_FILE="${1#*=}" ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
  shift
done

[ -f "${ENV_FILE}" ] || die "env file not found: ${ENV_FILE}"
require_cmd aws
require_cmd python3
require_cmd kubectl
require_aws_identity

if [ "${DRY_RUN:-0}" != "1" ]; then
  STATUS="$(cluster_status)"
  if [ "${STATUS}" != "ACTIVE" ]; then
    die "EKS cluster ${CLUSTER_NAME} is not ACTIVE (status: ${STATUS}). Run npm run aws:up first."
  fi
  configure_kubeconfig
  if ! kubectl -n "${NAMESPACE}" get secret nivaran-app-secrets >/dev/null 2>&1; then
    die "Secret ${NAMESPACE}/nivaran-app-secrets not found. Run npm run aws:secret first."
  fi
fi

ECR_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPO}"
if [ -z "${IMAGE:-}" ]; then
  if [ -n "${IMAGE_TAG:-}" ]; then
    IMAGE="${ECR_URI}:${IMAGE_TAG}"
  elif [ -f "${LAST_IMAGE_FILE}" ]; then
    IMAGE="$(head -n 1 "${LAST_IMAGE_FILE}" | tr -d '[:space:]')"
  else
    die "No image recorded at ${LAST_IMAGE_FILE}. Run npm run aws:image first or pass IMAGE=..."
  fi
fi

alb_mode="${ALB_MODE:-auto}"
alb_host="$(printf '%s' "${ALB_HOST:-}" | tr '[:upper:]' '[:lower:]')"
alb_cert="${ALB_CERT_ARN:-${ACM_CERTIFICATE_ARN:-}}"

WORK_DIR="$(mktemp -d /tmp/nivaranos-k8s-XXXXXX)"
chmod 700 "${WORK_DIR}"
cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

render_args=(
  --base-dir "${REPO_ROOT}/deploy/k8s"
  --out-dir "${WORK_DIR}"
  --env-file "${ENV_FILE}"
  --image "${IMAGE}"
  --namespace "${NAMESPACE}"
  --alb-mode "${alb_mode}"
  --aws-region "${AWS_REGION}"
)
if [ -n "${alb_host}" ]; then
  render_args+=(--alb-host "${alb_host}")
fi
if [ -n "${alb_cert}" ]; then
  render_args+=(--alb-cert-arn "${alb_cert}")
fi

python3 "${SCRIPT_DIR}/render-manifests.py" "${render_args[@]}"
if ! kubectl kustomize "${WORK_DIR}" >/dev/null; then
  die "kubectl kustomize rejected the rendered manifests."
fi

if grep -q 'ssl-redirect' "${WORK_DIR}/ingress.yaml"; then
  ingress_scheme="https"
  ingress_public_host="${alb_host}"
else
  ingress_scheme="http"
  ingress_public_host=""
  warn "HTTP-only ALB mode (no ACM certificate + ALB_HOST configured)."
  warn "Traffic and cookies are unencrypted; use HTTPS with a domain before real use."
fi

if [ "${DRY_RUN:-0}" = "1" ]; then
  log "Dry run: rendered and validated manifests for namespace ${NAMESPACE}."
  log "  image: ${IMAGE}"
  log "  ALB: ${ingress_scheme}${ingress_public_host:+ host=${ingress_public_host}} (no resources were applied)"
  exit 0
fi

current_image="$(kubectl -n "${NAMESPACE}" get deployment nivaran-app \
  -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"

log "Applying Kubernetes manifests and ALB Ingress in ${NAMESPACE}..."
kubectl apply -k "${WORK_DIR}" >/dev/null

if [ -n "${current_image}" ] && [ "${current_image}" = "${IMAGE}" ]; then
  log "Restarting Deployment so updated ConfigMap values are loaded..."
  kubectl -n "${NAMESPACE}" rollout restart deployment/nivaran-app >/dev/null
fi

if [ "${SKIP_WAIT}" = "1" ]; then
  log "Manifests applied (wait skipped). Check: kubectl -n ${NAMESPACE} get pods,ingress,hpa"
  exit 0
fi

log "Waiting for Deployment ${NAMESPACE}/nivaran-app rollout..."
if ! kubectl -n "${NAMESPACE}" rollout status deployment/nivaran-app --timeout=300s >/dev/null; then
  warn "Deployment did not become ready within 300s (check DB reachability/readiness probe)."
  kubectl -n "${NAMESPACE}" get pods >&2 || true
  die "Inspect next: kubectl -n ${NAMESPACE} describe pods && kubectl -n ${NAMESPACE} logs deployment/nivaran-app --tail=100"
fi
log "Deployment is ready."

if [ "${ALB_WAIT_SECONDS}" -gt 0 ]; then
  alb_dns=""
  tries=$(( (ALB_WAIT_SECONDS + 4) / 5 ))
  for _ in $(seq 1 "${tries}"); do
    alb_dns="$(kubectl -n "${NAMESPACE}" get ingress nivaran-app \
      -o jsonpath='{.status.loadBalancer.ingress[0].hostname}' 2>/dev/null || true)"
    [ -n "${alb_dns}" ] && break
    sleep 5
  done
  if [ -n "${alb_dns}" ]; then
    if [ "${ingress_scheme}" = "https" ]; then
      public_url="https://${ingress_public_host}"
    else
      public_url="http://${alb_dns}"
    fi
    log "ALB DNS: ${alb_dns}"
    log "App URL: ${public_url}"
    if [ "${ingress_scheme}" = "https" ]; then
      log "Point DNS (Route 53) for ${ingress_public_host} at the ALB DNS name above."
      log "Health check: curl -fsS ${public_url}/api/v1/system/live"
    else
      log "Health check: curl -fsS ${public_url}/api/v1/system/live"
    fi
  else
    warn "ALB hostname not assigned within ${ALB_WAIT_SECONDS}s; check the LB controller:"
    warn "  kubectl -n ${NAMESPACE} describe ingress nivaran-app"
    warn "  kubectl -n kube-system logs deployment/aws-load-balancer-controller"
  fi
else
  log "ALB wait skipped. Check: kubectl -n ${NAMESPACE} get ingress nivaran-app"
fi
