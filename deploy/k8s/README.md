# NivaranOS Kubernetes manifests (EKS + ALB)

Production shape: **one Next.js app** behind **one ALB**. The five local portal
ports (`npm run dev`) are an isolated training harness; they are not deployed.
`deploy/k8s/` contains the namespace, ConfigMap, Secret template, Deployment,
Service, ALB Ingress, HPA, PDB, maintenance CronJob, and kustomization.

## Commands at a glance

Run these from the repository root. Each command is idempotent unless noted and
never prints secret values.

| Command | What it does |
| --- | --- |
| `npm run aws:status` | Read-only cluster/ECR/ALB/NAT status and approximate burn |
| `npm run aws:up` | Create the ephemeral EKS cluster, nodegroup, ECR repo, LB controller, metrics-server, namespace |
| `npm run aws:supabase -- --dry-run` | Validate `DATABASE_URL` and list SQL migrations without applying |
| `npm run aws:supabase` | Apply all portable `supabase/migrations/*.sql` idempotently |
| `npm run aws:supabase -- --extensions` | Also apply extension-only PostGIS SQL |
| `npm run aws:supabase -- --seed --provision` | Migrate, seed the 800 verified CSVs, then provision hosted-demo fixtures/credentials |
| `npm run aws:image` | Build with public `NEXT_PUBLIC_*` build args and push an immutable ECR image |
| `npm run aws:secret` | Render/apply `nivaran-app-secrets` from `.env.local` + hosted-demo private JSON, then restart the app |
| `npm run aws:alb` | Render manifests into a temp directory and apply Deployment + Service + ALB Ingress |
| `npm run aws:down` | Delete the cluster, nodegroup, ALBs, IRSA role, and leftover stacks |

`aws:image`, `aws:secret`, `aws:alb`, and `aws:supabase` accept `--dry-run`
(or `DRY_RUN=1`). `aws:image` and `aws:alb` dry-runs still verify the AWS
identity; `aws:supabase -- --dry-run` still connects to the database.

## Prerequisites

- AWS credentials with permission for the resources in `deploy/eks/` and ECR
  (region `ap-south-1` by default).
- Tools: `aws`, `eksctl`, `kubectl`, `helm`, `docker`, `uv`, `python3`.
- A private `.env.local` (never committed) containing at least:
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `DATABASE_URL` (must belong to the same Supabase project; required for
    `aws:supabase` and `aws:secret`)
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `NEXT_PUBLIC_BASE_URL` (public origin; see build-time caveat below)
  - optional integrations: `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL`,
    `GEMINI_FALLBACK_MODEL`, `SARVAM_API_KEY`, `LANGFUSE_*`, Upstash
    `UPSTASH_REDIS_REST_*`, and Backblaze B2 `S3_*` variables
- `NEXT_PUBLIC_*` values are **baked into the image at build time** by
  `Dockerfile`. Keep `.env.local` values equal to the runtime ConfigMap values.
  Rebuild the image after changing them. If `NEXT_PUBLIC_BASE_URL` is unset,
  `aws:image` uses `https://$ALB_HOST` when `ALB_HOST` is set, otherwise
  `http://localhost:3000` (fine for relative navigation, wrong for absolute
  public links).
- No domain/ACM certificate is required for the HTTP-only dev ALB mode, but
  traffic and cookies are then unencrypted (see [ALB modes](#alb-modes)).

## Full deploy sequence

```bash
# 0. Cluster (skip if aws:status shows ACTIVE)
npm run aws:status
npm run aws:up

# 1. Database schema + seed + hosted-demo fixtures/credentials
npm run aws:supabase -- --dry-run
npm run aws:supabase -- --seed --provision

# 2. Build and push the app image (records immutable digest locally)
npm run aws:image -- --dry-run
npm run aws:image

# 3. Create/update the Kubernetes Secret (also restarts an existing Deployment)
npm run aws:secret -- --dry-run
npm run aws:secret

# 4. Apply the app, Service, HPA/PDB, CronJob, and ALB Ingress
npm run aws:alb -- --dry-run
npm run aws:alb

# 5. Tear down when done (ECR/image and IAM policy are kept)
npm run aws:down
```

`aws:alb` requires the cluster to be `ACTIVE`, the Secret to exist, and either
`~/.local/share/nivaranos/last-image` (written by `aws:image`) or `IMAGE=...` /
`IMAGE_TAG=...`. Rendered manifests go to a temp directory; the checked-in
`deploy/k8s/` placeholders stay untouched.

## Supabase migrations and seeding

`aws:supabase` wraps `scripts/aws/supabase-migrate.py` and the existing
provisioning scripts. It uses `uv run --with asyncpg`, opens one session
advisory lock, and applies each `supabase/migrations/*.sql` file in its own
transaction. The SQL is idempotent and safe to re-run.

```bash
# Migrations only (portable SQL, 27 files; PostGIS extension-only SQL skipped)
npm run aws:supabase

# Also apply supabase/migrations_pg_extensions/202612230101_ext_postgis.sql
npm run aws:supabase -- --extensions

# Migrations + seed verified CSVs + hosted-demo fixtures/credentials
npm run aws:supabase -- --seed --provision

# Rotate all hosted-demo member credentials/sessions and presenter code
npm run aws:supabase -- --provision --rotate
```

- `--seed` runs `npm run seed:csv`, which reads the default `.env.local`; it
  requires the default env file. `--provision` writes the private JSON used by
  `aws:secret`.
- `--provision` runs `scripts/provision-hosted-demo.py` (idempotent; preserves
  matching credentials and sessions unless `--rotate`); `--citizen UUID` and
  `--secret-file PATH` are passed through.
- Hosted Supabase already has `anon`, `authenticated`, and `service_role`; on a
  generic local PostgreSQL test server the migration helper creates the two API
  roles if absent. The app still needs real Supabase/PostgREST for deployment.
- The hosted project must be reachable from this environment. If `DATABASE_URL`
  fails, fix the project connectivity/DNS or use a restored/self-hosted
  Supabase and point `.env.local` at it before deploying.

## Image push (`aws:image`)

```bash
npm run aws:image                      # tag defaults to short git SHA
IMAGE_TAG=20261227 npm run aws:image
```

- Builds from the repository root with only public build args
  (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_M2_PREVIEW`, `NEXT_PUBLIC_M3_COLLECTIVE`,
  `NEXT_PUBLIC_M4_VILLAGE`, `NEXT_PUBLIC_M5_INTELLIGENCE`). Runtime secrets are
  never passed as build args or baked into layers.
- Ensures ECR repository `nivaranos-app`, logs Docker in with a short-lived ECR
  token, builds and pushes, then resolves and records the immutable
  `image@sha256:...` reference in `~/.local/share/nivaranos/last-image` (mode
  600).
- The hackathon manifests default all four `NEXT_PUBLIC_M*` flags to `true`;
  override them in `.env.local` if you want them disabled at build and runtime.

## Kubernetes Secret (`aws:secret`)

```bash
npm run aws:secret -- --dry-run
npm run aws:secret
# Production staff auth mode: omit the hosted-demo credential keys
SKIP_HOSTED_DEMO=1 npm run aws:secret
```

- Reads secrets from `.env.local` (or `--env-file PATH`) and, when both
  `RESOLUTION_TRAINING=hosted-demo` and `NIVARAN_HOSTED_DEMO=true` are active,
  the four `resolution_*` fields from
  `~/.local/share/nivaranos/hosted-demo-secrets.json` (override with
  `--hosted-demo-secrets PATH`).
- Applies `Secret nivaran/nivaran-app-secrets` through stdin without writing the
  manifest to disk, and creates the namespace if needed. If the Deployment
  already exists it runs `rollout restart` and waits for rollout.
- Passes through Gemini/Sarvam keys (including `GEMINI_PRIMARY_MODEL` and
  `GEMINI_FALLBACK_MODEL`), Langfuse keys, Upstash REST URL/token, and B2/S3
  variables. It never includes `OFFICER_DEMO_TOKEN` (rejected in production).
- If `MAINTENANCE_CRON_SECRET` is empty it generates a random value; set a
  stable value in `.env.local` if CronJob calls must survive Secret re-applies.
- `SKIP_HOSTED_DEMO=1` works only when the ConfigMap also disables hosted demo
  (`RESOLUTION_TRAINING=""` and `NIVARAN_HOSTED_DEMO=false`) and production staff
  `resolution_members.auth_user_id` links are configured.
- Manual template: `secret.example.yaml` shows the expected keys; do not commit
  filled values.

## ALB deployment (`aws:alb`)

```bash
# Default: HTTP-only catch-all ALB (no domain/certificate required; dev/demo only)
npm run aws:alb

# HTTPS with an existing ACM certificate in ap-south-1
ALB_HOST=app.example.com \
ALB_CERT_ARN=arn:aws:acm:ap-south-1:<ACCOUNT_ID>:certificate/... \
npm run aws:alb

# Use a specific image or tag instead of last-image
IMAGE="<ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com/nivaranos-app@sha256:..." npm run aws:alb
IMAGE_TAG=20261227 npm run aws:alb

# Apply without waiting for rollout/ALB DNS
SKIP_WAIT=1 npm run aws:alb
```

### ALB modes

- **Default / `ALB_MODE=auto`**: if both `ALB_HOST` and `ALB_CERT_ARN` are set,
  creates an HTTP:80 + HTTPS:443 Ingress with `ssl-redirect: 443` and the ACM
  certificate; otherwise creates an **HTTP-only** catch-all Ingress (`HTTP:80`)
  and prints a warning. Also accepts `ACM_CERTIFICATE_ARN` as an alias for the
  certificate ARN.
- **`ALB_MODE=https`**: requires `ALB_HOST` (lowercase DNS name) and
  `ALB_CERT_ARN` in the cluster region; fails otherwise.
- **`ALB_MODE=http`**: forces HTTP-only even if a host/cert is present.
- In HTTPS mode, after the ALB DNS name is printed, create a Route 53 alias (or
  external DNS record) for `ALB_HOST` pointing to that ALB. ACM validation must
  be complete before the listener works.
- **HTTP-only warning:** without a domain/ACM certificate, there is no TLS:
  traffic and cookies are unencrypted. Hosted-demo cookies derive `Secure` from
  `X-Forwarded-Proto` so the raw HTTP ALB demo works, but do not treat it as
  production or send real personal data over it.
- The ALB health check and pods use `GET /api/v1/system/live` (DB-free
  liveness). Readiness uses `GET /api/v1/system/health` (DB-aware), so pods stay
  `NotReady` and `aws:alb` times out if Supabase is unreachable. Use
  `--skip-wait` to apply manifests without blocking, or fix DB connectivity
  first.
- Rendered manifests use `NEXT_PUBLIC_*` values and flags from `.env.local`
  (with `RESOLUTION_TRAINING` only empty or `hosted-demo`; `local` is rejected
  on deployed servers).

Useful checks:

```bash
kubectl -n nivaran get pods,svc,ingress,hpa,pdb
kubectl -n nivaran describe ingress nivaran-app
kubectl -n nivaran logs deployment/nivaran-app --tail=100
# After ALB DNS is assigned:
curl -fsS http://<alb-dns>/api/v1/system/live
curl -fsS http://<alb-dns>/api/v1/system/health
```

`/api/v1/system/live` is read-only and DB-free; keep smoke checks read-only and
do not mutate demo data.

## Probes and manifests

- Liveness + ALB health check: `GET /api/v1/system/live` (no DB access).
- Readiness: `GET /api/v1/system/health` (DB-aware; returns 503 on DB failure).
- `NIVARAN_ASYNC_ANALYZE` stays `false` in the ConfigMap until a real queue
  worker consumes `analysis_jobs`.
- Maintenance runs as `CronJob/nivaran-maintenance` every 5 minutes against
  `MAINTENANCE_URL` with the Secret's `MAINTENANCE_CRON_SECRET`.
- `deploy/k8s/` remains the source template; do not paste account IDs or secret
  values into the committed files.

Prerequisites outside these manifests: an EKS cluster + node group, ECR, AWS
Load Balancer Controller, metrics-server (HPA), and an OTel Collector endpoint
if exporting OTLP. For the ephemeral dev cluster, use `npm run aws:up` /
`npm run aws:down`; see [`deploy/eks/README.md`](../eks/README.md).

## Hackathon hosted-demo mode

Without real Supabase Auth staff accounts, hosted demo enables presenter login
when **all** of these are present:

- ConfigMap: `RESOLUTION_ENABLED=true`, `RESOLUTION_TRAINING=hosted-demo`,
  `NIVARAN_HOSTED_DEMO=true`.
- Secret: `RESOLUTION_LOCAL_RESIDENT` (complete demo citizen auth UUID),
  `RESOLUTION_MEMBERS` (JSON list of hosted `resolution_members` IDs/persons/
  roles/departments), `RESOLUTION_CODES` (JSON map member UUID -> 32+ byte random
  secret whose SHA-256 matches `resolution_members.credential`),
  `RESOLUTION_DEMO_ACCESS` (8-digit presenter code).
- Build args + runtime ConfigMap: `NEXT_PUBLIC_M2_PREVIEW`,
  `NEXT_PUBLIC_M3_COLLECTIVE`, `NEXT_PUBLIC_M4_VILLAGE`,
  `NEXT_PUBLIC_M5_INTELLIGENCE` all `true` (the manifests default these to
  `true`; override in `.env.local` to disable).

### Provision hosted-demo fixtures and credentials

Prerequisites: all `supabase/migrations/*.sql` applied, the 800 verified seed
grievances present under `SYNTHETIC_DEMO`, and the Nanded `resolution_members`
roster complete and not yet linked to Supabase Auth (`auth_user_id IS NULL`).
`.env.local` (or `--env-file`) must define `DATABASE_URL` matching
`NEXT_PUBLIC_SUPABASE_URL`.

```bash
npm run aws:supabase -- --dry-run
npm run aws:supabase -- --seed --provision
```

Equivalent direct helper commands:

```bash
uv run --with asyncpg python scripts/provision-hosted-demo.py --dry-run
uv run --with asyncpg python scripts/provision-hosted-demo.py
uv run --with asyncpg python scripts/provision-hosted-demo.py --rotate
```

The script is idempotent and runs all mutations in one transaction. It verifies
the 800 seed fixtures, 20 departments and 44-member roster; completes the
existing demo citizen profile; inserts missing synthetic resolution
orders/cases/events, notices, discovery places/threshold, reviewer grants,
collective staff and receipt links; and never modifies `LIVE` cases. Re-running
without `--rotate` preserves generated member credentials and active staff
sessions. `--rotate` replaces all 44 member credentials, clears their sessions,
and generates a new 8-digit presenter code; run `npm run aws:secret` immediately
afterward. `--citizen <auth-user-uuid>` selects the demo citizen when
`citizen_profiles` is empty or ambiguous, and `--secret-file` overrides the
output path.

The script never prints secret values. By default it writes them to
`~/.local/share/nivaranos/hosted-demo-secrets.json` (mode 600 in a mode-700
directory, tagged with `project_ref`). `npm run aws:secret` reads that file and
applies the four values directly into `nivaran-app-secrets`, then restarts the
Deployment. Presenters sign in on `/resolution` with the 8-digit
`RESOLUTION_DEMO_ACCESS` code and can switch roles; `demo_intake` and receipt
flows use `RESOLUTION_LOCAL_RESIDENT`. Manual handoff (if not using
`aws:secret`): copy the four JSON fields into a private manifest based on
`secret.example.yaml` (mode 600), `kubectl apply -f` it, delete the temporary
file, and restart the Deployment.

Store credentials only in the Kubernetes Secret and the private local file.
For real production staff auth, disable both hosted-demo flags in `.env.local`
(`RESOLUTION_TRAINING=""`, `NIVARAN_HOSTED_DEMO=false`), run
`SKIP_HOSTED_DEMO=1 npm run aws:secret`, and link Supabase Auth users via
`resolution_members.auth_user_id`. Never commit or log secrets.

Backblaze B2 and Upstash setup: see
[the deployment plan](../../docs/aws_b2_kubernetes_deployment_plan.md).
