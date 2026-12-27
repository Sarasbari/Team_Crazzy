#!/usr/bin/env bash
# Create an ephemeral, cost-minimized EKS cluster (no NAT, public subnets only),
# then install the AWS Load Balancer Controller and ensure metrics-server exists.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

validate_settings
require_cmd aws
require_aws_identity
require_cmd eksctl
require_cmd kubectl
require_cmd helm

STATUS="$(cluster_status)"
CONFIG_FILE=""

cleanup() {
  if [ -n "${CONFIG_FILE}" ] && [ -f "${CONFIG_FILE}" ]; then
    rm -f "${CONFIG_FILE}"
  fi
}
trap cleanup EXIT

case "${STATUS}" in
  MISSING)
    require_usable_default_vpc
    CONFIG_FILE="$(mktemp /tmp/nivaranos-eks-XXXXXX.yaml)"
    write_cluster_config "${CONFIG_FILE}"
    if [ "${DRY_RUN}" = "1" ]; then
      log "DRY_RUN=1: validated generated eksctl config for ${CLUSTER_NAME} (${NODE_COUNT}x ${NODE_TYPE}, no NAT):"
      cat "${CONFIG_FILE}"
      eksctl create cluster --config-file "${CONFIG_FILE}" --dry-run >/dev/null
      log "Dry run complete; no AWS resources were created."
      exit 0
    fi
    log "Creating EKS cluster ${CLUSTER_NAME} in ${AWS_REGION} (${NODE_COUNT}x ${NODE_TYPE}, spot=${SPOT}, no NAT)..."
    eksctl create cluster --config-file "${CONFIG_FILE}" --timeout 35m
    ;;
  CREATING)
    if [ "${DRY_RUN}" = "1" ]; then
      log "DRY_RUN=1: cluster ${CLUSTER_NAME} already exists with status ${STATUS}; skipping creation."
      exit 0
    fi
    log "Cluster ${CLUSTER_NAME} is already CREATING; waiting for it to become active..."
    aws eks wait cluster-active --name "${CLUSTER_NAME}" --region "${AWS_REGION}"
    ;;
  ACTIVE|UPDATING)
    if [ "${DRY_RUN}" = "1" ]; then
      log "DRY_RUN=1: cluster ${CLUSTER_NAME} already exists with status ${STATUS}; skipping creation."
      exit 0
    fi
    log "Cluster ${CLUSTER_NAME} already exists (${STATUS}); reconciling add-ons."
    ;;
  *)
    die "Cluster ${CLUSTER_NAME} is in status ${STATUS}; wait for it to settle or run npm run aws:down."
    ;;
esac

log "Waiting for cluster and nodegroup to be active..."
aws eks wait cluster-active --name "${CLUSTER_NAME}" --region "${AWS_REGION}"
if ! aws eks wait nodegroup-active --cluster-name "${CLUSTER_NAME}" \
  --nodegroup-name "${NODEGROUP_NAME}" --region "${AWS_REGION}"; then
  die "Nodegroup ${NODEGROUP_NAME} did not become ACTIVE. Check: aws eks describe-nodegroup --cluster-name ${CLUSTER_NAME} --nodegroup-name ${NODEGROUP_NAME} --region ${AWS_REGION}"
fi

configure_kubeconfig

log "Waiting for at least one schedulable node to be Ready..."
nodes=""
for _ in $(seq 1 36); do
  nodes="$(kubectl get nodes --no-headers 2>/dev/null || true)"
  [ -n "${nodes}" ] && break
  sleep 5
done
[ -n "${nodes}" ] || die "No Kubernetes nodes joined the cluster."
kubectl wait --for=condition=Ready nodes --all --timeout=300s >/dev/null

VPC_ID="$(aws eks describe-cluster --name "${CLUSTER_NAME}" --region "${AWS_REGION}" \
  --query 'cluster.resourcesVpcConfig.vpcId' --output text)"

# The ALB controller discovers internet-facing ALBs via these subnet tags; the default
# VPC's subnets do not have them. Tagging is idempotent and adds no cost.
for subnet_id in $(aws eks describe-cluster --name "${CLUSTER_NAME}" --region "${AWS_REGION}" \
  --query 'cluster.resourcesVpcConfig.subnetIds' --output text); do
  aws ec2 create-tags --region "${AWS_REGION}" --resources "${subnet_id}" \
    --tags "Key=kubernetes.io/role/elb,Value=1" "Key=kubernetes.io/cluster/${CLUSTER_NAME},Value=shared"
done

# ECR repository (kept between cluster deletions so the image cache stays available).
if aws ecr describe-repositories --region "${AWS_REGION}" --repository-names "${ECR_REPO}" >/dev/null 2>&1; then
  log "ECR repository ${ECR_REPO} already exists."
else
  log "Creating ECR repository ${ECR_REPO}..."
  aws ecr create-repository --region "${AWS_REGION}" --repository-name "${ECR_REPO}" \
    --image-scanning-configuration scanOnPush=true >/dev/null
fi
ECR_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPO}"

# Namespace for the application manifests.
kubectl create namespace "${NAMESPACE}" --dry-run=client -o yaml | kubectl apply -f - >/dev/null

# IAM policy for the AWS Load Balancer Controller (v3.8.0 policy).
POLICY_ARN="$(aws iam list-policies --scope Local \
  --query "Policies[?PolicyName=='${ALB_POLICY_NAME}'].Arn | [0]" --output text)"
if [ -z "${POLICY_ARN}" ] || [ "${POLICY_ARN}" = "None" ]; then
  log "Creating IAM policy ${ALB_POLICY_NAME}..."
  POLICY_ARN="$(aws iam create-policy --policy-name "${ALB_POLICY_NAME}" \
    --policy-document "file://${ALB_POLICY_FILE}" --query 'Policy.Arn' --output text)"
else
  log "Reusing IAM policy ${ALB_POLICY_NAME}."
fi

# IRSA role + service account. Existing service accounts are updated in place.
if kubectl -n "${ALB_CONTROLLER_NAMESPACE}" get serviceaccount "${ALB_CONTROLLER_SA}" >/dev/null 2>&1 \
  && [ -n "$(kubectl -n "${ALB_CONTROLLER_NAMESPACE}" get serviceaccount "${ALB_CONTROLLER_SA}" \
    -o jsonpath='{.metadata.annotations.eks\.amazonaws\.com/role-arn}' 2>/dev/null || true)" ]; then
  log "IRSA service account already configured."
else
  log "Creating IRSA service account for AWS Load Balancer Controller..."
  eksctl create iamserviceaccount \
    --cluster "${CLUSTER_NAME}" \
    --region "${AWS_REGION}" \
    --namespace "${ALB_CONTROLLER_NAMESPACE}" \
    --name "${ALB_CONTROLLER_SA}" \
    --role-name "${ALB_ROLE_NAME}" \
    --attach-policy-arn "${POLICY_ARN}" \
    --override-existing-serviceaccounts \
    --approve
fi

log "Installing/upgrading AWS Load Balancer Controller ${ALB_CHART_VERSION}..."
helm repo add eks https://aws.github.io/eks-charts --force-update >/dev/null
helm repo update eks >/dev/null
helm upgrade --install aws-load-balancer-controller eks/aws-load-balancer-controller \
  --namespace "${ALB_CONTROLLER_NAMESPACE}" \
  --version "${ALB_CHART_VERSION}" \
  --set clusterName="${CLUSTER_NAME}" \
  --set region="${AWS_REGION}" \
  --set vpcId="${VPC_ID}" \
  --set serviceAccount.create=false \
  --set serviceAccount.name="${ALB_CONTROLLER_SA}" \
  --set replicaCount="${ALB_REPLICAS}" \
  --wait --timeout 10m >/dev/null

METRICS_ADDON_STATUS="$(aws eks describe-addon --cluster-name "${CLUSTER_NAME}" \
  --addon-name metrics-server --region "${AWS_REGION}" --query 'addon.status' --output text 2>/dev/null || true)"
case "${METRICS_ADDON_STATUS}" in
  ACTIVE|CREATING|UPDATING)
    log "metrics-server EKS addon detected (${METRICS_ADDON_STATUS}); skipping Helm install."
    ;;
  *)
    log "Installing/upgrading metrics-server ${METRICS_SERVER_CHART_VERSION} via Helm..."
    helm repo add metrics-server https://kubernetes-sigs.github.io/metrics-server/ --force-update >/dev/null
    helm repo update metrics-server >/dev/null
    helm upgrade --install metrics-server metrics-server/metrics-server \
      --namespace kube-system \
      --version "${METRICS_SERVER_CHART_VERSION}" \
      --wait --timeout 10m >/dev/null
    ;;
esac

cat >&2 <<EOF
[nivaran-eks] Cluster is ready.
  Name:        ${CLUSTER_NAME}
  Region:      ${AWS_REGION}
  Context:     ${CLUSTER_NAME}
  Node group:  ${NODEGROUP_NAME} (${NODE_COUNT}x ${NODE_TYPE}, spot=${SPOT})
  ECR:         ${ECR_URI}
  Namespace:   ${NAMESPACE}
  Running:     AWS Load Balancer Controller, metrics-server

  Build/push the app image, create the Secret, and apply manifests in deploy/k8s/.
  Stop all cluster billing with: npm run aws:down
EOF
