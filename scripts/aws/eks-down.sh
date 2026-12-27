#!/usr/bin/env bash
# Delete the ephemeral EKS cluster and clean up resources that would otherwise keep billing
# (load balancers created by the ALB controller, orphaned eksctl CloudFormation stacks, IRSA role).
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

require_cmd aws
require_aws_identity
require_cmd eksctl

STATUS="$(cluster_status)"
stack_prefix="eksctl-${CLUSTER_NAME}-"
alb_deleted=0

delete_cluster_load_balancers() {
  local arns arn
  arns="$(cluster_albs)"
  for arn in ${arns}; do
    [ "${arn}" = "None" ] && continue
    log "Deleting leftover load balancer: ${arn}"
    if aws elbv2 delete-load-balancer --region "${AWS_REGION}" --load-balancer-arn "${arn}" >/dev/null 2>&1; then
      alb_deleted=1
    else
      warn "Could not delete load balancer ${arn}; check it in the AWS console."
    fi
  done
  if [ "${alb_deleted}" = "1" ]; then
    sleep 15
  fi
}

delete_cluster_target_groups() {
  local arns arn
  arns="$(cluster_target_groups)"
  for arn in ${arns}; do
    [ "${arn}" = "None" ] && continue
    if ! aws elbv2 delete-target-group --region "${AWS_REGION}" --target-group-arn "${arn}" >/dev/null 2>&1; then
      warn "Could not delete leftover target group ${arn} (may still be in use)."
    fi
  done
}

wait_alb_cleanup() {
  if ! wait_for_cluster_albs_gone 24; then
    warn "Load balancer(s) tagged for cluster ${CLUSTER_NAME} still exist after waiting; deleting directly."
    delete_cluster_load_balancers
    wait_for_cluster_albs_gone 24 || warn "Some load balancers may still be deleting; re-run npm run aws:down if needed."
  fi
}

delete_iamserviceaccount_stack() {
  local stack_name="${stack_prefix}addon-iamserviceaccount-${ALB_CONTROLLER_NAMESPACE}-${ALB_CONTROLLER_SA}"
  if aws cloudformation describe-stacks --region "${AWS_REGION}" --stack-name "${stack_name}" >/dev/null 2>&1; then
    log "Deleting IRSA service account stack ${stack_name}..."
    if ! eksctl delete iamserviceaccount \
      --cluster "${CLUSTER_NAME}" \
      --region "${AWS_REGION}" \
      --namespace "${ALB_CONTROLLER_NAMESPACE}" \
      --name "${ALB_CONTROLLER_SA}" \
      --approve --wait --timeout 15m >/dev/null 2>&1; then
      warn "eksctl could not delete the IRSA service account; orphan stack cleanup will retry."
    fi
  fi
}

cleanup_orphan_stacks() {
  local pass name status
  for pass in 1 2; do
    while IFS=$'\t' read -r name status; do
      [ -n "${name}" ] || continue
      [ "${name}" = "None" ] && continue
      # Delete dependent stacks (nodegroup/addon) before the cluster stack.
      if [ "${pass}" = "1" ] && [ "${name}" = "${stack_prefix}cluster" ]; then
        continue
      fi
      log "Deleting leftover CloudFormation stack ${name} (${status})..."
      aws cloudformation delete-stack --region "${AWS_REGION}" --stack-name "${name}"
      if ! aws cloudformation wait stack-delete-complete --region "${AWS_REGION}" --stack-name "${name}"; then
        warn "Stack ${name} did not delete cleanly; check CloudFormation events."
      fi
    done <<< "$(aws cloudformation list-stacks --region "${AWS_REGION}" \
      --stack-status-filter CREATE_COMPLETE CREATE_FAILED ROLLBACK_COMPLETE UPDATE_COMPLETE UPDATE_FAILED UPDATE_ROLLBACK_COMPLETE DELETE_FAILED \
      --query "StackSummaries[?starts_with(StackName, '${stack_prefix}')].[StackName,StackStatus]" \
      --output text 2>/dev/null || true)"
  done
}

if [ "${STATUS}" = "MISSING" ]; then
  log "No EKS cluster named ${CLUSTER_NAME} found in ${AWS_REGION}; checking for leftover billable resources."
else
  log "Stopping cluster ${CLUSTER_NAME} (${STATUS})..."
  if command -v kubectl >/dev/null 2>&1; then
    if configure_kubeconfig 2>/dev/null; then
      log "Deleting Ingress resources so the controller can remove ALBs..."
      kubectl -n "${NAMESPACE}" delete ingress --all --ignore-not-found --timeout=60s >/dev/null 2>&1 || \
        warn "Could not delete Ingress resources (cluster API may be unreachable)."
      kubectl -n "${NAMESPACE}" delete service -l app.kubernetes.io/name=nivaranos --ignore-not-found >/dev/null 2>&1 || true
      wait_alb_cleanup
    else
      warn "Could not update kubeconfig; skipping in-cluster cleanup and using AWS cleanup path."
    fi
  else
    warn "kubectl not installed; skipping in-cluster cleanup and using AWS cleanup path."
  fi

  delete_iamserviceaccount_stack

  log "Deleting EKS cluster ${CLUSTER_NAME} (nodegroup + control plane + OIDC)..."
  if ! eksctl delete cluster --name "${CLUSTER_NAME}" --region "${AWS_REGION}" \
    --disable-nodegroup-eviction --wait --timeout 35m; then
    die "eksctl delete cluster failed. Check the AWS console/CloudFormation, then re-run npm run aws:down."
  fi
fi

# Clean up any ALBs/target groups or stacks left by a failed create or interrupted delete.
wait_alb_cleanup
delete_cluster_load_balancers
wait_for_cluster_albs_gone 12 || warn "Load balancers tagged for ${CLUSTER_NAME} still appear to be deleting."
delete_cluster_target_groups
cleanup_orphan_stacks

remaining_stacks="$(aws cloudformation list-stacks --region "${AWS_REGION}" \
  --stack-status-filter CREATE_COMPLETE CREATE_FAILED ROLLBACK_COMPLETE UPDATE_COMPLETE UPDATE_FAILED UPDATE_ROLLBACK_COMPLETE DELETE_FAILED \
  --query "StackSummaries[?starts_with(StackName, '${stack_prefix}')].StackName" \
  --output text 2>/dev/null || true)"
if [ -n "${remaining_stacks}" ] && [ "${remaining_stacks}" != "None" ]; then
  warn "Remaining CloudFormation stacks: ${remaining_stacks}"
else
  log "No leftover eksctl CloudFormation stacks for ${CLUSTER_NAME}."
fi

if [ "${STATUS}" = "MISSING" ]; then
  done_message="No EKS cluster ${CLUSTER_NAME} is running. Cleanup complete; no EKS control-plane or node charges."
else
  done_message="Cluster ${CLUSTER_NAME} is deleted. EKS control-plane and node charges have stopped."
fi

cat >&2 <<EOF
[nivaran-eks] ${done_message}
  Kept intentionally (negligible cost): ECR repository ${ECR_REPO}, IAM policy ${ALB_POLICY_NAME}.
  Verify with: npm run aws:status
EOF
