#!/usr/bin/env bash
# Read-only summary of the ephemeral EKS cluster and estimated running cost.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

require_cmd aws
require_aws_identity

STATUS="$(cluster_status)"
hourly="0"
unknown_cost=0

printf 'AWS account: %s | region: %s\n' "${AWS_ACCOUNT_ID}" "${AWS_REGION}"
printf 'Cluster: %s | status: %s\n' "${CLUSTER_NAME}" "${STATUS}"

if [ "${STATUS}" != "MISSING" ] && [ "${STATUS}" != "DELETING" ]; then
  info="$(aws eks describe-cluster --name "${CLUSTER_NAME}" --region "${AWS_REGION}" \
    --query 'cluster.[version,endpoint,resourcesVpcConfig.vpcId]' --output text)"
  printf 'Cluster details (version, endpoint, vpc): %s\n' "${info}"
  hourly="$(awk -v h="${hourly}" 'BEGIN { printf "%.4f", h + 0.10 }')"
  printf '  - EKS control plane: ~$0.10/hr\n'
elif [ "${STATUS}" = "DELETING" ]; then
  printf '  - Cluster is DELETING (control-plane billing stops once deletion completes).\n'
  hourly="$(awk -v h="${hourly}" 'BEGIN { printf "%.4f", h + 0.10 }')"
fi

ng_info="$(aws eks list-nodegroups --cluster-name "${CLUSTER_NAME}" --region "${AWS_REGION}" \
  --query 'nodegroups' --output text 2>/dev/null || true)"
if [ -n "${ng_info}" ] && [ "${ng_info}" != "None" ]; then
  printf 'Node groups:\n'
  for ng in ${ng_info}; do
    ng_line="$(aws eks describe-nodegroup --cluster-name "${CLUSTER_NAME}" \
      --nodegroup-name "${ng}" --region "${AWS_REGION}" \
      --query 'nodegroup.[status,scalingConfig.desiredSize,instanceTypes[0]]' --output text 2>/dev/null || true)"
    printf '  - %s: %s\n' "${ng}" "${ng_line}"
  done
fi

instances="$(aws ec2 describe-instances --region "${AWS_REGION}" \
  --filters "Name=tag:eks:cluster-name,Values=${CLUSTER_NAME}" \
    "Name=instance-state-name,Values=pending,running" \
  --query 'Reservations[].Instances[].[InstanceId,InstanceType]' --output text 2>/dev/null || true)"
if [ -n "${instances}" ] && [ "${instances}" != "None" ]; then
  printf 'Nodes (running/pending):\n'
  while IFS=$'\t ' read -r iid itype; do
    [ -n "${iid}" ] || continue
    case "${itype}" in
      t3.small) rate="0.0208" ;;
      t3.medium) rate="0.0416" ;;
      t3.large) rate="0.0832" ;;
      t3.xlarge) rate="0.1664" ;;
      c7i-flex.large) rate="0.0848" ;;
      m7i-flex.large) rate="0.1008" ;;
      m5.large) rate="0.096" ;;
      *) rate="0"; unknown_cost=1 ;;
    esac
    hourly="$(awk -v h="${hourly}" -v r="${rate}" 'BEGIN { printf "%.4f", h + r }')"
    printf '  - %s (%s): ~$%s/hr\n' "${iid}" "${itype}" "${rate}"
  done <<< "${instances}"
fi

albs="$(cluster_albs | tr '\t' '\n' | awk 'NF && $0 != "None"')"
alb_count="$(printf '%s\n' "${albs}" | awk 'NF' | wc -l | tr -d ' ')"
printf 'Cluster ALBs: %s\n' "${alb_count}"
if [ "${alb_count}" -gt 0 ]; then
  hourly="$(awk -v h="${hourly}" -v n="${alb_count}" 'BEGIN { printf "%.4f", h + (0.0225 * n) }')"
  printf '  - ALB base charge: ~$0.0225/hr each (plus LCU usage)\n'
fi

nat_ids="$(aws ec2 describe-nat-gateways --region "${AWS_REGION}" \
  --filter Name=state,Values=available --query 'NatGateways[].NatGatewayId' --output text 2>/dev/null || true)"
nat_count="$(printf '%s\n' "${nat_ids}" | tr '\t' '\n' | awk 'NF && $0 != "None"' | wc -l | tr -d ' ')"
printf 'NAT gateways in region: %s (this stack disables NAT)\n' "${nat_count}"
if [ "${nat_count}" -gt 0 ]; then
  hourly="$(awk -v h="${hourly}" -v n="${nat_count}" 'BEGIN { printf "%.4f", h + (0.045 * n) }')"
fi

ecr_uri="$(aws ecr describe-repositories --region "${AWS_REGION}" --repository-names "${ECR_REPO}" \
  --query 'repositories[0].repositoryUri' --output text 2>/dev/null || true)"
printf 'ECR repository (%s): %s\n' "${ECR_REPO}" "${ecr_uri:-not created}"

if [ "${STATUS}" = "MISSING" ] && [ "${alb_count}" -eq 0 ] && [ "${nat_count}" -eq 0 ]; then
  printf 'No active EKS/ALB/NAT charges seen for this cluster.\n'
elif awk -v h="${hourly}" 'BEGIN { exit !(h > 0) }'; then
  day="$(awk -v h="${hourly}" 'BEGIN { printf "%.2f", h * 24 }')"
  printf 'Approximate base burn while running: ~$%s/hr (~$%s/day).\n' "${hourly}" "${day}"
  printf 'Excludes ALB LCU, EBS/ECR storage, data transfer, and taxes. Run `npm run aws:down` to stop.\n'
fi
if [ "${unknown_cost}" = "1" ]; then
  printf 'Note: one or more node instance types were not in the local price table; estimate excludes them.\n'
fi

if [ "${STATUS}" = "MISSING" ]; then
  orphans="$(aws cloudformation list-stacks --region "${AWS_REGION}" \
    --stack-status-filter CREATE_COMPLETE CREATE_FAILED ROLLBACK_COMPLETE UPDATE_COMPLETE UPDATE_FAILED UPDATE_ROLLBACK_COMPLETE DELETE_FAILED \
    --query "StackSummaries[?starts_with(StackName, 'eksctl-${CLUSTER_NAME}-')].StackName" \
    --output text 2>/dev/null || true)"
  if [ -n "${orphans}" ] && [ "${orphans}" != "None" ]; then
    printf 'WARNING: leftover CloudFormation stacks: %s (run `npm run aws:down` to clean up)\n' "${orphans}"
  fi
fi
