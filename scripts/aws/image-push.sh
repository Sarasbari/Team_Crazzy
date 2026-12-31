#!/usr/bin/env bash
# Build and push the NivaranOS app image to ECR with the public NEXT_PUBLIC_* build args.
# Runtime secrets are never passed as build args. The pushed immutable image@sha256
# reference is recorded privately for `npm run aws:alb`.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

usage() {
  cat >&2 <<'EOF'
Usage: npm run aws:image [-- --dry-run] [--env-file PATH]

Environment overrides:
  IMAGE_TAG                 ECR image tag (default: short git SHA)
  NEXT_PUBLIC_*             public values baked into the image (override .env.local)
  DRY_RUN=1                 validate and print the plan without building/pushing
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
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

ENV_FILE="${ENV_FILE:-${DEFAULT_ENV_FILE}}"
[ -f "${ENV_FILE}" ] || die "env file not found: ${ENV_FILE}"
require_cmd aws
require_cmd docker
require_aws_identity

resolve_required() {
  local name="$1" value
  value="$(setting "${name}" "" "${ENV_FILE}")"
  [ -n "${value}" ] || die "${name} must be set in ${ENV_FILE} or the environment"
  printf '%s' "${value}"
}

supabase_url="$(resolve_required NEXT_PUBLIC_SUPABASE_URL)"
supabase_anon="$(resolve_required NEXT_PUBLIC_SUPABASE_ANON_KEY)"
clerk_pk="$(setting NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY "" "${ENV_FILE}")"
# Match render-manifests.py: use explicit NEXT_PUBLIC_BASE_URL, or derive the
# HTTPS origin from ALB_HOST when supplied, otherwise local dev default.
base_url="$(setting NEXT_PUBLIC_BASE_URL "" "${ENV_FILE}")"
if [ -z "${base_url}" ] && [ -n "${ALB_HOST:-}" ]; then
  base_url="https://$(printf '%s' "${ALB_HOST}" | tr '[:upper:]' '[:lower:]')"
fi
if [ -z "${base_url}" ]; then
  base_url="http://localhost:3000"
fi

case "${supabase_url}" in
  http://*|https://*) ;;
  *) die "NEXT_PUBLIC_SUPABASE_URL must start with http:// or https://" ;;
esac
case "${base_url}" in
  http://*|https://*) ;;
  *) die "NEXT_PUBLIC_BASE_URL must start with http:// or https://" ;;
esac

m2="$(setting NEXT_PUBLIC_M2_PREVIEW "true" "${ENV_FILE}")"
m3="$(setting NEXT_PUBLIC_M3_COLLECTIVE "true" "${ENV_FILE}")"
m4="$(setting NEXT_PUBLIC_M4_VILLAGE "true" "${ENV_FILE}")"
m5="$(setting NEXT_PUBLIC_M5_INTELLIGENCE "true" "${ENV_FILE}")"
for pair in \
  "NEXT_PUBLIC_M2_PREVIEW=${m2}" \
  "NEXT_PUBLIC_M3_COLLECTIVE=${m3}" \
  "NEXT_PUBLIC_M4_VILLAGE=${m4}" \
  "NEXT_PUBLIC_M5_INTELLIGENCE=${m5}"; do
  key="${pair%%=*}"
  value="${pair#*=}"
  case "${value}" in true|false) ;; *) die "${key} must be true or false" ;; esac
done

TAG="${IMAGE_TAG:-}"
if [ -z "${TAG}" ]; then
  TAG="$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || true)"
  [ -n "${TAG}" ] || TAG="$(date -u +%Y%m%d%H%M%S)"
fi
if ! printf '%s' "${TAG}" | grep -Eq '^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$'; then
  die "IMAGE_TAG is not a valid Docker/ECR tag"
fi

ECR_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPO}"

case "${base_url}" in
  http://localhost:*|http://127.0.0.1:*|https://localhost:*|https://127.0.0.1:*)
    log "NOTE: NEXT_PUBLIC_BASE_URL=${base_url} is baked into this image. Set NEXT_PUBLIC_BASE_URL in ${ENV_FILE} (or ALB_HOST for HTTPS) to the public URL before building a deployed image."
    ;;
esac

if [ "${DRY_RUN}" = "1" ]; then
  log "DRY_RUN=1: would build ${ECR_URI}:${TAG} from ${ENV_FILE}"
  log "  build args: NEXT_PUBLIC_SUPABASE_URL (set), NEXT_PUBLIC_SUPABASE_ANON_KEY (set),"
  log "    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$( [ -n "${clerk_pk}" ] && printf 'set' || printf 'empty' ),"
  log "    NEXT_PUBLIC_BASE_URL=${base_url}, M2=${m2}, M3=${m3}, M4=${m4}, M5=${m5}"
  log "  would ensure ECR repository ${ECR_REPO}, push, then record the immutable digest in ${LAST_IMAGE_FILE}"
  log "Dry run complete; nothing was built or pushed."
  exit 0
fi

if aws ecr describe-repositories --region "${AWS_REGION}" --repository-names "${ECR_REPO}" >/dev/null 2>&1; then
  log "Using ECR repository ${ECR_REPO}."
else
  log "Creating ECR repository ${ECR_REPO}..."
  aws ecr create-repository --region "${AWS_REGION}" --repository-name "${ECR_REPO}" \
    --image-scanning-configuration scanOnPush=true >/dev/null
fi

log "Authenticating Docker to ${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com..."
aws ecr get-login-password --region "${AWS_REGION}" \
  | docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com" >/dev/null

log "Building ${ECR_URI}:${TAG} (public build args only)..."
docker build \
  --build-arg "NEXT_PUBLIC_SUPABASE_URL=${supabase_url}" \
  --build-arg "NEXT_PUBLIC_SUPABASE_ANON_KEY=${supabase_anon}" \
  --build-arg "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${clerk_pk}" \
  --build-arg "NEXT_PUBLIC_BASE_URL=${base_url}" \
  --build-arg "NEXT_PUBLIC_M2_PREVIEW=${m2}" \
  --build-arg "NEXT_PUBLIC_M3_COLLECTIVE=${m3}" \
  --build-arg "NEXT_PUBLIC_M4_VILLAGE=${m4}" \
  --build-arg "NEXT_PUBLIC_M5_INTELLIGENCE=${m5}" \
  -t "${ECR_URI}:${TAG}" "${REPO_ROOT}"

log "Pushing ${ECR_URI}:${TAG}..."
docker push "${ECR_URI}:${TAG}" >&2

digest="$(docker inspect --format='{{range .RepoDigests}}{{println .}}{{end}}' "${ECR_URI}:${TAG}" 2>/dev/null \
  | awk -v prefix="${ECR_URI}@" 'index($0, prefix) == 1 { print substr($0, length(prefix) + 1); exit }')"
if [ -z "${digest}" ]; then
  digest="$(aws ecr describe-images --region "${AWS_REGION}" --repository-name "${ECR_REPO}" \
    --image-ids "imageTag=${TAG}" --query 'imageDetails[0].imageDigest' --output text)"
fi
case "${digest}" in
  sha256:*) ;;
  *) die "could not resolve pushed image digest for ${ECR_URI}:${TAG}" ;;
esac

IMAGE_REF="${ECR_URI}@${digest}"
state_dir="$(dirname "${LAST_IMAGE_FILE}")"
mkdir -p "${state_dir}"
chmod 700 "${state_dir}" 2>/dev/null || true
( umask 077; printf '%s\n' "${IMAGE_REF}" > "${LAST_IMAGE_FILE}" )
chmod 600 "${LAST_IMAGE_FILE}" 2>/dev/null || true

log "Pushed immutable image: ${IMAGE_REF}"
log "Recorded for aws:alb: ${LAST_IMAGE_FILE}"
