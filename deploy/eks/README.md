# Ephemeral EKS cluster lifecycle (cost-minimized dev)

The cluster is intentionally **ephemeral**: EKS charges for the control plane (~$0.10/hr) and nodes even with no traffic, and there is no "pause". Create the cluster only for a dev session and delete it when done.

## Commands

```bash
# Validate the generated cluster config without creating anything
DRY_RUN=1 npm run aws:up

# Create cluster + nodegroup + ECR + LB controller + metrics-server (~15-20 min)
npm run aws:up

# Show status and approximate hourly burn (read-only)
npm run aws:status

# Delete cluster, nodegroup, ALBs/target groups, IRSA role, and leftover CloudFormation stacks
npm run aws:down
```

Requirements: `aws` (credentials with permission to create the resources), `eksctl`, `kubectl`, and `helm`. Deploying the app also uses `docker`, `python3`, and `uv`. The scripts automatically include `~/.local/bin` in `PATH`.

## What `aws:up` creates

- EKS 1.37 cluster in `ap-south-1`, with OIDC/IRSA enabled and control-plane logging disabled.
- One managed node group, default `1 x c7i-flex.large` (2 vCPU / 4 GB, 20 GB gp3) in the default VPC's **public subnets**. New AWS Free Plan accounts cannot launch non-Free-Tier types such as `t3.medium`, so the default is a Free-Tier-eligible type. No NAT gateway is created; nodes use public IPs for egress. The public subnets are tagged `kubernetes.io/role/elb=1` so the ALB controller can discover them.
- ECR repository `nivaranos-app` (kept between cluster deletions so image layers are cached).
- AWS Load Balancer Controller v3.8.0 with its IAM policy and IRSA role.
- `metrics-server`: the EKS addon installed by eksctl; the script falls back to Helm only if the addon is absent.
- Namespace `nivaran`.

Public-subnets-only is a dev cost tradeoff (no NAT ~$1/day). The node security group is still managed by EKS and the LB controller; the EKS API endpoint is public with IAM authentication.

## Cost controls

- Control plane: ~$0.10/hr (~$2.40/day) while the cluster exists.
- Node: `1 x c7i-flex.large` on-demand ~$0.085/hr (~$2/day) in `ap-south-1`; set `SPOT=true` to use Spot (interruptible) or adjust `NODE_TYPE` / `NODE_COUNT`. Free-Tier-eligible alternatives: `t3.small` (2 GB, tighter memory, ~$0.022/hr), `m7i-flex.large` (8 GB, ~$0.101/hr).
- SQL/Redis/media are external (hosted Supabase, Upstash, Backblaze B2), so no RDS/ElastiCache/S3 cost here.
- ALB only exists after `deploy/k8s/ingress.yaml` is applied. Base ALB charge ~$0.0225/hr plus LCU; `aws:down` waits for and deletes leftover cluster ALBs so they don't keep billing.
- `aws:down` does not delete the ECR repository or the tiny IAM policy; both cost effectively nothing and speed up the next session.

Override defaults via environment variables, for example:

```bash
CLUSTER_NAME=nivaranos NODE_TYPE=t3.large NODE_COUNT=2 SPOT=true npm run aws:up
```

Supported settings are defined in [`scripts/aws/common.sh`](../../scripts/aws/common.sh).

## Cleanup guarantees

`aws:down`:

1. Updates kubeconfig and deletes `Ingress` resources in `nivaran` so the LB controller deletes its ALBs.
2. Waits for ALBs tagged `elbv2.k8s.aws/cluster=<cluster>` to disappear, deleting them directly if the controller is unreachable.
3. Deletes the IRSA service-account CloudFormation stack.
4. Runs `eksctl delete cluster --disable-nodegroup-eviction` (force node removal is safe because the whole cluster is being deleted, and avoids PDB drain stalls on a single node).
5. Removes any leftover `eksctl-<cluster>-*` CloudFormation stacks and tagged ALBs/target groups from a failed create or interrupted delete.

Run `npm run aws:status` after `aws:down` to confirm there are no active EKS/ALB/NAT charges.

## Files

- [`scripts/aws/common.sh`](../../scripts/aws/common.sh) — shared defaults and helpers; generates the eksctl config with the default VPC's public subnets.
- [`scripts/aws/eks-up.sh`](../../scripts/aws/eks-up.sh), [`eks-down.sh`](../../scripts/aws/eks-down.sh), [`eks-status.sh`](../../scripts/aws/eks-status.sh).
- [`aws-load-balancer-controller-policy.json`](aws-load-balancer-controller-policy.json) — official AWS Load Balancer Controller v3.8.0 IAM policy (`docs/install/iam_policy.json`).

## Deploying the app on top

After `aws:up`, use the helper commands from [`deploy/k8s/README.md`](../k8s/README.md):

```bash
npm run aws:supabase -- --dry-run
npm run aws:supabase -- --seed --provision   # seed + hosted-demo fixtures (if reachable)

npm run aws:image                            # build/push image, record immutable digest
npm run aws:secret                           # apply nivaran-app-secrets without printing values
npm run aws:alb                              # apply manifests + ALB Ingress
```

There is no domain/ACM certificate by default, so `aws:alb` falls back to an **HTTP-only** catch-all ALB and prints a warning: traffic and cookies are unencrypted and the hosted-demo cookie logic only relaxes `Secure` behind HTTP. Use it for dev/demos only; for HTTPS create an ACM certificate in `ap-south-1`, run with `ALB_HOST=app.example.com ALB_CERT_ARN=arn:aws:acm:...`, and point DNS at the printed ALB DNS name. Alternatively `kubectl -n nivaran port-forward svc/nivaran-app 3000:80` works for local checks. Once a domain is available, add the ACM certificate and Route 53 record, then re-run `aws:alb`.
