#!/usr/bin/env bash
# Shared configuration and helpers for the ephemeral EKS lifecycle scripts.
# All settings can be overridden with environment variables; no secrets belong here.

export PATH="${HOME}/.local/bin:${PATH}"

AWS_REGION="${AWS_REGION:-ap-south-1}"
CLUSTER_NAME="${CLUSTER_NAME:-nivaranos}"
K8S_VERSION="${K8S_VERSION:-1.37}"
# Default to a Free-Tier-eligible 2 vCPU / 4 GB type (new AWS Free Plan accounts
# cannot launch non-Free-Tier types such as t3.medium). Override with NODE_TYPE.
NODE_TYPE="${NODE_TYPE:-c7i-flex.large}"
NODE_COUNT="${NODE_COUNT:-1}"
NODE_VOLUME_SIZE="${NODE_VOLUME_SIZE:-20}"
SPOT="${SPOT:-false}"
NAMESPACE="${NAMESPACE:-nivaran}"
ECR_REPO="${ECR_REPO:-nivaranos-app}"
NODEGROUP_NAME="${NODEGROUP_NAME:-${CLUSTER_NAME}-ng}"
ALB_POLICY_NAME="${ALB_POLICY_NAME:-NivaranOSAWSLoadBalancerControllerPolicy}"
ALB_ROLE_NAME="${ALB_ROLE_NAME:-nivaranos-${CLUSTER_NAME}-alb-controller}"
ALB_CONTROLLER_NAMESPACE="kube-system"
ALB_CONTROLLER_SA="aws-load-balancer-controller"
ALB_CHART_VERSION="${ALB_CHART_VERSION:-3.8.0}"
METRICS_SERVER_CHART_VERSION="${METRICS_SERVER_CHART_VERSION:-3.14.0}"
ALB_REPLICAS="${ALB_REPLICAS:-1}"
DRY_RUN="${DRY_RUN:-0}"
export AWS_REGION

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ALB_POLICY_FILE="${REPO_ROOT}/deploy/eks/aws-load-balancer-controller-policy.json"
DEFAULT_ENV_FILE="${ENV_FILE:-${REPO_ROOT}/.env.local}"
LOCAL_STATE_DIR="${NIVARAN_LOCAL_STATE_DIR:-${HOME}/.local/share/nivaranos}"
LAST_IMAGE_FILE="${LAST_IMAGE_FILE:-${LOCAL_STATE_DIR}/last-image}"

log() { printf '[nivaran-eks] %s\n' "$*" >&2; }
warn() { printf '[nivaran-eks] WARN: %s\n' "$*" >&2; }
die() {
  printf '[nivaran-eks] ERROR: %s\n' "$*" >&2
  exit 1
}

# Read a KEY=VALUE line from an env file without executing shell syntax.
# Returns 0 and prints the value (possibly empty) when the key exists; 1 if absent.
env_file_get() {
  local file="$1" wanted="$2" line key value first=1
  [ -f "${file}" ] || return 1
  while IFS= read -r line || [ -n "${line}" ]; do
    if [ "${first}" = "1" ]; then
      line="${line#$'\xEF\xBB\xBF'}"
      first=0
    fi
    line="${line%$'\r'}"
    line="${line#"${line%%[![:space:]]*}"}"
    [ -n "${line}" ] || continue
    case "${line}" in \#*) continue ;; esac
    case "${line}" in *=*) ;; *) continue ;; esac
    key="${line%%=*}"
    value="${line#*=}"
    key="${key%"${key##*[![:space:]]}"}"
    key="${key#"${key%%[![:space:]]*}"}"
    [ "${key}" = "${wanted}" ] || continue
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [ "${#value}" -ge 2 ]; then
      case "${value}" in
        \"*\"|\'*\') value="${value:1:${#value}-2}" ;;
      esac
    fi
    printf '%s' "${value}"
    return 0
  done < "${file}"
  return 1
}

# Resolve a setting with explicit environment override, then env file, then default.
setting() {
  local name="$1" default="${2:-}" file="${3:-${DEFAULT_ENV_FILE}}" file_value
  if [[ -v "${name}" ]]; then
    printf '%s' "${!name}"
    return 0
  fi
  if file_value="$(env_file_get "${file}" "${name}")"; then
    printf '%s' "${file_value}"
    return 0
  fi
  printf '%s' "${default}"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "missing required command: $1"
}

require_aws_identity() {
  require_cmd aws
  AWS_ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text 2>/dev/null || true)"
  if [ -z "${AWS_ACCOUNT_ID}" ] || [ "${AWS_ACCOUNT_ID}" = "None" ]; then
    die "AWS credentials are not usable. Configure AWS CLI credentials first."
  fi
  export AWS_ACCOUNT_ID
}

validate_settings() {
  case "${NODE_COUNT}" in
    ''|*[!0-9]*) die "NODE_COUNT must be a positive integer" ;;
  esac
  [ "${NODE_COUNT}" -ge 1 ] || die "NODE_COUNT must be at least 1"
  case "${NODE_VOLUME_SIZE}" in
    ''|*[!0-9]*) die "NODE_VOLUME_SIZE must be a positive integer" ;;
  esac
  case "${SPOT}" in
    true|false) ;;
    *) die "SPOT must be true or false" ;;
  esac
  [ -f "${ALB_POLICY_FILE}" ] || die "missing IAM policy file: ${ALB_POLICY_FILE}"
}

cluster_status() {
  local status
  status="$(aws eks describe-cluster --name "${CLUSTER_NAME}" --region "${AWS_REGION}" \
    --query 'cluster.status' --output text 2>/dev/null || true)"
  if [ -z "${status}" ] || [ "${status}" = "None" ]; then
    printf 'MISSING'
  else
    printf '%s' "${status}"
  fi
}

require_usable_default_vpc() {
  if [ -z "${VPC_ID:-}" ]; then
    VPC_ID="$(aws ec2 describe-vpcs --region "${AWS_REGION}" \
      --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)"
    if [ -z "${VPC_ID}" ] || [ "${VPC_ID}" = "None" ]; then
      die "No default VPC found in ${AWS_REGION}; no NAT is created by this setup, so a public VPC/subnets are required."
    fi
  fi

  PUBLIC_SUBNETS_TSV="$(aws ec2 describe-subnets --region "${AWS_REGION}" \
    --filters "Name=vpc-id,Values=${VPC_ID}" \
    --query 'Subnets[?MapPublicIpOnLaunch==`true`].[AvailabilityZone,SubnetId]' \
    --output text | sort)"
  if [ -z "${PUBLIC_SUBNETS_TSV}" ] || [ "${PUBLIC_SUBNETS_TSV}" = "None" ]; then
    die "No public subnets with auto-assigned public IPs found in VPC ${VPC_ID}."
  fi
  local azs
  azs="$(printf '%s\n' "${PUBLIC_SUBNETS_TSV}" | awk 'NF {print $1}' | sort -u | wc -l | tr -d ' ')"
  [ "${azs}" -ge 2 ] || die "Need public subnets in at least two availability zones in VPC ${VPC_ID} (found ${azs})."
  export VPC_ID PUBLIC_SUBNETS_TSV
}

write_cluster_config() {
  local out="$1"
  cat > "${out}" <<EOF
# Generated by scripts/aws/eks-up.sh. Do not commit account-specific IDs.
apiVersion: eksctl.io/v1alpha5
kind: ClusterConfig
metadata:
  name: ${CLUSTER_NAME}
  region: ${AWS_REGION}
  version: "${K8S_VERSION}"
  tags:
    Project: nivaranos
    Environment: dev
    ManagedBy: eksctl
iam:
  withOIDC: true
# Keep explicit pre-Auto-Mode behavior (managed nodegroup + networking addons).
autoModeConfig:
  enabled: false
vpc:
  id: ${VPC_ID}
  nat:
    gateway: Disable
  clusterEndpoints:
    publicAccess: true
    privateAccess: false
  subnets:
    public:
EOF
  local az subnet
  while IFS=$'\t ' read -r az subnet; do
    [ -n "${az}" ] || continue
    printf '      %s:\n        id: %s\n' "${az}" "${subnet}" >> "${out}"
  done <<< "${PUBLIC_SUBNETS_TSV}"
  cat >> "${out}" <<EOF
cloudWatch:
  clusterLogging:
    enableTypes: []
managedNodeGroups:
  - name: ${NODEGROUP_NAME}
    instanceType: ${NODE_TYPE}
    desiredCapacity: ${NODE_COUNT}
    minSize: ${NODE_COUNT}
    maxSize: ${NODE_COUNT}
    volumeSize: ${NODE_VOLUME_SIZE}
    volumeType: gp3
    privateNetworking: false
    spot: ${SPOT}
    amiFamily: AmazonLinux2023
    disableIMDSv1: true
    labels:
      workload: nivaranos
    tags:
      Project: nivaranos
      Environment: dev
EOF
}

configure_kubeconfig() {
  local kubeconfig="${KUBECONFIG:-${HOME}/.kube/config}"
  mkdir -p "$(dirname "${kubeconfig}")"
  aws eks update-kubeconfig --name "${CLUSTER_NAME}" --region "${AWS_REGION}" --alias "${CLUSTER_NAME}" >/dev/null
  kubectl config use-context "${CLUSTER_NAME}" >/dev/null 2>&1 || true
}

cluster_albs() {
  aws resourcegroupstaggingapi get-resources --region "${AWS_REGION}" \
    --resource-type-filters elasticloadbalancing:loadbalancer \
    --tag-filters "Key=elbv2.k8s.aws/cluster,Values=${CLUSTER_NAME}" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text 2>/dev/null || true
}

cluster_target_groups() {
  aws resourcegroupstaggingapi get-resources --region "${AWS_REGION}" \
    --resource-type-filters elasticloadbalancing:targetgroup \
    --tag-filters "Key=elbv2.k8s.aws/cluster,Values=${CLUSTER_NAME}" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text 2>/dev/null || true
}

wait_for_cluster_albs_gone() {
  local tries="${1:-24}" i arns
  for i in $(seq 1 "${tries}"); do
    arns="$(cluster_albs)"
    if [ -z "${arns}" ] || [ "${arns}" = "None" ]; then
      return 0
    fi
    sleep 5
  done
  return 1
}
