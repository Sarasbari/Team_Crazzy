---
type: guide
status: live
description: AWS EKS + ALB + Backblaze B2 + observability deployment plan and production readiness improvements.
---

# Deploy NivaranOS on AWS + Backblaze B2 + Kubernetes

Target topology: Route 53 → ALB (HTTPS/ACM) → EKS (Next.js standalone via AWS Load Balancer Controller) with hosted Supabase (or self-hosted Supabase Postgres) and Upstash Redis, private media in Backblaze B2 via presigned uploads, and OTLP telemetry pushed to an in-cluster collector or Grafana Cloud.

## 1. Current state vs. deployment gaps

| Area | Current state | Gap for AWS + B2 + Kubernetes |
|---|---|---|
| Container | Multi-stage `node:22-alpine`, runs `node server.js` as uid 1001, port 3000, `.next/standalone` (`Dockerfile`, `next.config.ts`) | Kubernetes ignores Docker `HEALTHCHECK`; add probes. `NEXT_PUBLIC_*` values are baked at build time, so build one image per environment or inject public config at runtime. |
| Local orchestration | Single app service in `compose.yaml`, `.env.local`, host OTLP `127.0.0.1:4318` | Development-only; not a production topology. |
| Portals | Five local ports via `scripts/portals.ts` + PGlite REST bridge | Demo harness only. Production runs one Next.js app serving all role views behind one origin. Do not run the PGlite gateway in Kubernetes. |
| Object storage | `src/lib/storage/r2.ts` is now an S3-compatible presigner supporting Backblaze B2 (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, gated by `NIVARAN_MEDIA_STORAGE_ENABLED=true`) with legacy `R2_*` fallback | Configure B2 bucket/application key/CORS and verify one real presigned PUT in staging; `media_objects` still holds inline resolution attachments separately. |
| Database / auth | Hosted Supabase (`NEXT_PUBLIC_SUPABASE_URL`, anon/service keys, Supabase Auth JWT, PostgREST) | Keep hosted Supabase for the hackathon, or self-host matching `supabase/postgres:15.8.1.060` to guarantee pgvector 0.8.7 (`halfvec(768)`), PostGIS, and pg_trgm. |
| Rate limiting | Upstash REST distributed limits with in-memory fallback; `/api/v1/resolution` POST uses per-process `enforceRateLimit` (240/min per IP) | Configure Upstash in-cluster; fallback and resolution POST buckets are per-pod, not shared across replicas. |
| Async analysis | `NIVARAN_ASYNC_ANALYZE=true` enqueues `analysis_jobs` (`src/lib/orchestrator/async-jobs.ts`) | No queue consumer/worker exists in the repo. Keep the flag **false** until a worker is implemented. |
| Maintenance | `GET /api/v1/system/maintenance` with Bearer `MAINTENANCE_CRON_SECRET` | Run as a Kubernetes CronJob. |
| Health | `/api/v1/system/health` checks the DB and returns 503 on DB failure; `/api/v1/system/live` is a DB-free process liveness probe | Use `/live` for K8s liveness and ALB health; use `/health` for readiness. |
| Telemetry | OTLP push to `OTEL_EXPORTER_OTLP_ENDPOINT` (`src/lib/telemetry/otel.ts`), Langfuse direct | Point OTLP at the cluster collector service (or Grafana Cloud); keep Langfuse Cloud tracing. |

## 2. Target architecture

```text
                         Route53  app.<domain>
                                  │
                         [AWS WAF] (optional, rate-based rule)
                                  │
                     ALB  HTTPS:443 (ACM cert, HTTP→HTTPS)
                     public subnets, 2–3 AZs
                                  │  target-type=ip
            ┌─────────────────────┴──────────────────────┐
            │            EKS cluster (private subnets)   │
            │                                            │
            │  AWS Load Balancer Controller Ingress      │
            │                  │                         │
            │  Service nivaran-app :3000 (ClusterIP)     │
            │  Deployment nivaran-app (2–6 pods, HPA)    │
            │    Next.js standalone server.js            │
            │    /api/v1/system/live    (liveness)       │
            │    /api/v1/system/health  (readiness)      │
            │                  │                         │
            │  CronJob: maintenance every 5–10 min       │
            │  Job: migrations + seed (CI/Argo hook)     │
            │  otel-collector :4318 → Prom/Loki/Tempo/Grafana │
            │  (or OTLP → Grafana Cloud)                 │
            └───────┬───────────────┬────────────┬───────┘
                    │               │            │  presigned PUT direct
              Supabase          Upstash       Backblaze B2
              Postgres/Auth     Redis REST    (private bucket)
              (hosted or        (rate limit)   ▲
               in-cluster)                     │ browser
                    │                          │
        Gemini / Sarvam / Langfuse Cloud  ──┘ (egress via NAT)
        ECR (image pull via node role / IRSA)
```

One ALB → one `nivaran-app` Deployment is the correct production shape. The five local portals are role views of the same app; keep one Service and rely on existing RBAC/`resolution_members` for role isolation.

## 3. AWS and Kubernetes layout

### VPC and cluster

- 2–3 AZs; public subnets only for ALB and NAT; EKS nodes and any self-hosted database in private subnets.
- EKS managed node group with 2× `t3.medium` (2 vCPU / 4 GB) across 2 AZs, or Karpenter/Cluster Autoscaler for the full production shape.
- **Ephemeral dev cluster (current setup):** `npm run aws:up`, `npm run aws:status`, and `npm run aws:down` manage a cost-minimized cluster using the default VPC's public subnets with **no NAT gateway**, one Free-Tier-eligible `c7i-flex.large` node, ECR, AWS Load Balancer Controller (IRSA + Helm), and the EKS `metrics-server` addon. New AWS Free Plan accounts reject `t3.medium` with "not eligible for Free Tier"; override `NODE_TYPE` only with an eligible type. EKS cannot be paused, so delete the cluster when a dev session ends; `aws:down` also waits for/deletes leftover ALBs and CloudFormation stacks so nothing keeps billing. See [`deploy/eks/README.md`](../deploy/eks/README.md) for details and overrides (`SPOT=true`, `NODE_COUNT`, etc.).
- Add-ons for the production shape: VPC CNI, CoreDNS, kube-proxy, EBS CSI (if PVCs), `metrics-server`, AWS Load Balancer Controller, External Secrets Operator.
- Budget alternative: k3s on EC2 avoids the EKS control-plane fee, but the requested path is ephemeral EKS.

### Ingress and load balancer

- AWS Load Balancer Controller with an ALB Ingress (`scheme: internet-facing`, `target-type: ip`, ACM certificate, `ssl-redirect: 443`, health check path `/api/v1/system/live`).
- `npm run aws:alb` renders and applies the manifests into a temp directory. With `ALB_HOST` + `ALB_CERT_ARN` (HTTPS/ACM) it creates the HTTPS listener and HTTP→HTTPS redirect; without them it creates an HTTP-only catch-all ALB for dev/demo and warns that traffic/cookies are unencrypted.
- Set ALB idle timeout ≥ 120s because `/api/v1/grievances/[id]/analyze` has `maxDuration = 60`.
- Attach WAF optionally with a coarse rate-based rule; keep route-level app limits in Upstash.

### App Deployment

- `replicas: 2`, rolling update `maxUnavailable: 0`, `maxSurge: 1`.
- Topology spread across AZs / pod anti-affinity.
- Requests ~250m CPU / 512Mi; limits ~1 CPU / 1Gi (tune from metrics).
- `runAsNonRoot`, uid 1001, `allowPrivilegeEscalation: false`, drop ALL capabilities, `seccompProfile: RuntimeDefault`; `readOnlyRootFilesystem` if no temp writes (verify).
- `terminationGracePeriodSeconds: 30` plus preStop sleep 10 so ALB target deregistration completes.
- `PodDisruptionBudget minAvailable: 1`.
- HPA min 2 / max 6 on CPU (later RPS via KEDA/Prometheus).

### Probes

- `/api/v1/system/live` returns 200 without DB access (implemented); use it for Kubernetes liveness and the ALB health check.
- Keep `/api/v1/system/health` (DB check) for Kubernetes readiness. Using the DB-dependent route as liveness would cause restart storms during a database blip.

### CronJobs and Jobs

- Maintenance CronJob: `GET /api/v1/system/maintenance` with `Authorization: Bearer $MAINTENANCE_CRON_SECRET` every 5–10 minutes.
- Migration/seed Job (CI pipeline step or Argo CD hook): apply `supabase/migrations/*.sql`, extension migrations, then seed (`scripts/seed-csv.ts`, optional `seed:embeddings`, staff via `scripts/m1-auth.mjs`). Never run migrations from each app pod or at container startup.

### Secrets and networking

- AWS Secrets Manager via External Secrets Operator → Kubernetes Secret.
- Runtime secrets: `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `SARVAM_API_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_PUBLIC_KEY`, `UPSTASH_REDIS_REST_TOKEN`, B2/S3 keys, `MAINTENANCE_CRON_SECRET`.
- Build-time public values: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_M2_PREVIEW`, `NEXT_PUBLIC_M3_COLLECTIVE`, `NEXT_PUBLIC_M4_VILLAGE`, `NEXT_PUBLIC_M5_INTELLIGENCE` (Docker build args; keep runtime ConfigMap values equal). Never put runtime secrets in Docker build args or image layers.
- NAT egress for Gemini, Sarvam, Langfuse, B2, and Upstash; VPC endpoints for ECR, S3, Secrets Manager, and CloudWatch where useful.
- Restrict security-group egress; avoid broad NetworkPolicies that block Load Balancer Controller-managed ALB targets.
- Legacy dev-token fallback (`isLegacyDevTokenAllowed()`) is already disabled in production unless dev flags are set; keep `NIVARAN_ENABLE_TEST_DB_HOOK` unset.

### CI/CD

- `.github/workflows/ci.yml` can adopt the local commands (`npm run aws:image` → ECR with immutable digest, `npm run aws:alb` → manifests/ALB); for the full production shape, move to a GitHub OIDC role, image scan, and deploy via Helm/Kustomize/Argo CD.
- Secret scanning: Gitleaks runs in CI over full git history and as a pre-commit hook via `.gitleaks.toml`. Contributors run `npm run hooks:install`; scan locally with `npm run secrets:scan`. Keep `.env.local` untracked and rotate any real key found in history.
- Add a post-deploy smoke check against the ALB URL (read-only `/api/v1/system/live` and `/api/v1/system/health`).

## 4. Backblaze B2 integration

Backblaze B2 is S3-compatible; `src/lib/storage/r2.ts` now exposes an S3-compatible presigner with Backblaze B2 support and legacy `R2_*` fallback. Manifests under [`deploy/k8s/`](../deploy/k8s/README.md) consume a `nivaran-app-secrets` Secret populated with the B2 and Upstash values below.

Quick setup:

1. Create a **private** bucket (for example `nivaran-private-prod`) and note its region, e.g. `us-west-004`; endpoint is `https://s3.us-west-004.backblazeb2.com`.
2. Create an **Application Key** restricted to that bucket (list/read/write/delete files; do not use the master key).
3. Add a bucket CORS rule (Backblaze console → Bucket Settings → CORS Rules):
   ```json
   [
     {
       "allowedOrigins": ["https://app.example.com"],
       "allowedOperations": ["s3_put", "s3_get", "s3_head"],
       "allowedHeaders": ["content-type"],
       "exposeHeaders": ["ETag"],
       "maxAgeSeconds": 3600
     }
   ]
   ```
4. Set the env values (see `.env.example` / `deploy/k8s/secret.example.yaml`). Generalize to an S3-compatible presigner with configuration such as:

```env
NIVARAN_MEDIA_STORAGE_ENABLED=true
S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
S3_REGION=us-west-004
S3_BUCKET_NAME=nivaran-private-prod
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_FORCE_PATH_STYLE=true   # or false if using virtual-hosted bucket endpoint
```

Implementation notes:

- `src/lib/storage/r2.ts` signs with the configured B2 region (not `auto`), configurable host, and correct canonical URI for path-style vs virtual-hosted bucket.
- Legacy `R2_*` aliases remain supported. The disabled route error is now `MEDIA_STORAGE_DISABLED`.
- Verify presigned `PUT` with `content-type` and `UNSIGNED-PAYLOAD` against a real B2 bucket in staging before cutover (`npm test` covers URL shape offline). Add a MinIO-backed integration test in CI.
- Bucket configuration:
  - Private bucket.
  - Application key scoped to this bucket only (`listBuckets/listFiles/readFiles/writeFiles/deleteFiles`, not the master key).
  - CORS: allow app origin `https://app.<domain>`, method `PUT`, header `content-type`, expose `ETag`.
  - Lifecycle rule expiring quarantine objects consistent with DPDP retention (e.g. 30 days); keep default server-side encryption.
- `/api/v1/resolution` still accepts inline base64 attachments up to ~21 MB in JSON. B2 presign only covers `/api/v1/media/presign`; for scale, move resolution attachments/site proofs onto the same presigned B2 flow.

### Upstash Redis (rate limiting)

- Create a Redis database in the region closest to the cluster, then copy the REST URL and standard token from the console (Connect → REST).
- Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in `.env.local` / `nivaran-app-secrets`.
- The app uses `EVAL` over REST for atomic sliding windows (already implemented in `src/lib/http/rate-limit-redis.ts`); no extra client library is required because Upstash is consumed via the REST endpoint using `fetch`.
- Verify connectivity with `curl -sS -H "Authorization: Bearer $UPSTASH_REDIS_REST_TOKEN" "$UPSTASH_REDIS_REST_URL/ping"`; expected `{"result":"PONG"}`. Sensitive routes fail closed (503) if Redis is configured but unreachable; low-risk reads degrade to in-process limits with `X-RateLimit-Degraded: 1`.

## 5. Database choice

**Recommended for the hackathon: keep hosted Supabase** (existing project and integration). It already provides PostgREST, GoTrue auth, RLS, pgvector 0.8.7, PostGIS, pg_trgm, and backups.

Hardening: restrict network access to the NAT EIP where available, rotate keys, enable PITR/backups on Pro, and watch the free-tier inactivity pause.

**If AWS-only is required:** do not assume RDS has the exact `pgvector 0.8.7` version required by `halfvec(768)` migrations. Self-host using `supabase/postgres:15.8.1.060` on EKS with EBS gp3 plus PostgREST/GoTrue/Kong (or the Supabase self-hosted Helm chart). Treat this as Phase 2, not a first hackathon deploy.

## 6. Production environment and flags

- Kubernetes manifests live in `deploy/k8s/` (namespace, ConfigMap, Secret template, Deployment, Service, ALB Ingress, HPA, PDB, maintenance CronJob, kustomization). Full command reference and flags are in [`deploy/k8s/README.md`](../deploy/k8s/README.md).
- Deployment commands (run against a reachable Supabase project and an active cluster from `npm run aws:up`):

  ```bash
  # Validate and apply portable migrations; optionally add PostGIS, seed, and provision demo
  npm run aws:supabase -- --dry-run
  npm run aws:supabase -- --seed --provision

  # Build/push immutable image to ECR (public NEXT_PUBLIC_* build args only)
  npm run aws:image

  # Apply Secret from .env.local + private hosted-demo JSON (never prints values)
  npm run aws:secret -- --dry-run
  npm run aws:secret

  # Apply ConfigMap/Deployment/Service/HPA/PDB/CronJob/Ingress + ALB
  # (HTTP-only dev ALB by default; set ALB_HOST + ALB_CERT_ARN for HTTPS)
  npm run aws:alb
  ```

- Runtime: `NEXT_PUBLIC_BASE_URL=https://app.<domain>`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector.observability.svc.cluster.local:4318`, `OTEL_SERVICE_NAME=nivaranos`, Langfuse keys/base URL/project id, Upstash URL/token, B2/S3 variables. `GEMINI_PRIMARY_MODEL` and `GEMINI_FALLBACK_MODEL` from `.env.local` are included in the Secret when set.
- Feature/security flags:
  - `NIVARAN_ASYNC_ANALYZE=false`
  - `NIVARAN_DEMO_SIMULATIONS=false`
  - `NIVARAN_ENABLE_TEST_DB_HOOK` unset
  - `SANITATION_JOBS_ENABLED=false`
  - `PAPER_PORTALS`, `PAPER_QA`, `NIVARAN_QA_BUILD` unset
  - `RESOLUTION_ENABLED=true` only if the resolution portal is in scope
  - `NEXT_PUBLIC_M2_PREVIEW`, `NEXT_PUBLIC_M3_COLLECTIVE`, `NEXT_PUBLIC_M4_VILLAGE`, `NEXT_PUBLIC_M5_INTELLIGENCE` all `true` for the hackathon demo (also build args)
- **Hackathon hosted-demo mode (explicit, not production staff auth):** requires BOTH `RESOLUTION_TRAINING=hosted-demo` and `NIVARAN_HOSTED_DEMO=true`, plus `RESOLUTION_LOCAL_RESIDENT` (complete citizen profile UUID), `RESOLUTION_MEMBERS`, `RESOLUTION_CODES` and `RESOLUTION_DEMO_ACCESS` (8 digits) in `nivaran-app-secrets`. It enables presenter-code login on `/resolution`, role switching, `SYNTHETIC_DEMO` source selection and `demo_intake`, while leaving `PAPER_PORTALS`/`/training/*`/isolated tabs local-only. Cookies derive `Secure` from HTTPS/`X-Forwarded-Proto` so the raw HTTP ALB dev mode works; TLS still required before treating anything as production. Disable the two flags and remove demo codes to return to Supabase Auth staff JWTs linked via `resolution_members.auth_user_id`.
  Provision the demo fixtures and private credentials after applying all migrations and seeding the 800 verified CSV rows (idempotent; preserves codes/sessions unless `--rotate`; never edits `LIVE` cases or prints secrets):

  ```bash
  npm run aws:supabase -- --dry-run
  npm run aws:supabase -- --seed --provision
  # Rotate all member credentials/sessions and the presenter code:
  npm run aws:supabase -- --provision --rotate
  ```

  The provisioner writes `RESOLUTION_MEMBERS`, `RESOLUTION_CODES`, `RESOLUTION_DEMO_ACCESS` and `RESOLUTION_LOCAL_RESIDENT` to `~/.local/share/nivaranos/hosted-demo-secrets.json` (mode 600, directory mode 700). `npm run aws:secret` reads that file, renders the private `nivaran-app-secrets` Secret through stdin without writing it to disk, applies it, and restarts the Deployment. Full handoff steps are in [`deploy/k8s/README.md`](../deploy/k8s/README.md#provision-hosted-demo-fixtures-and-credentials).

## 7. Prioritized improvements

### P0 — before exposing the ALB

1. ~~Add the S3-compatible/B2 storage adapter (endpoint, region, bucket, path-style)~~ **Implemented** in `src/lib/storage/r2.ts`; still verify a real presigned PUT + CORS against the B2 bucket in staging.
2. ~~Add `/api/v1/system/live` and split liveness/readiness/ALB health checks.~~ **Implemented**.
3. Migrations + seed verification can run via `npm run aws:supabase -- --seed --provision` (also runnable as a CI/Job step); verify the image contains `data/*.csv` (currently present in `.next/standalone/data` via tracing — add a container test or explicit copy to guarantee it).
4. Flush OTel batch processors and Langfuse on `SIGTERM`; the current flush hook lives in the local gateway, not in `server.js`/Next instrumentation.
5. Keep `NIVARAN_ASYNC_ANALYZE=false` until a real queue worker exists.

### P1 — scale and correctness

6. Implement an analysis worker (claim `analysis_jobs` RPC + worker Deployment/CronJob) before enabling async analysis.
7. Move `/api/v1/resolution` POST onto distributed rate limiting; trust only ALB-appended IPs (current `getClientIp` takes the leftmost `X-Forwarded-For`, which is spoofable unless ALB/XFF behavior is configured).
8. Enforce rate limits at ALB/WAF in addition to Upstash; make Upstash mandatory in production and alert on `X-RateLimit-Degraded`.
9. Move large inline resolution media payloads to B2 presigned uploads.
10. Harden shutdown, cookies, and headers: verify `Secure` cookies behind HTTPS, minimize `/health` error detail, rotate demo tokens, add NetworkPolicies and image scanning.

### P2 — operations and observability

11. Deploy an OTel Collector (or Grafana Cloud OTLP) with resource attributes (`deployment.environment=prod`); keep stdout JSON going to CloudWatch or Loki; preserve the `source="next"` / `source="gateway"` metric labels so dashboards do not collide.
12. Adapt smoke/load tests for the public single-origin URL (the current 5-port smoke is local-gateway specific). Run read-only Open311/health smoke post-deploy and k6 arrival-rate tests only on staging/prod with explicit approval.
13. Backups/DR: Supabase PITR or scheduled `pg_dump` to encrypted B2/S3, documented restore runbook, cost alerts, and HPA tuning from real metrics.

## Related

- [System Architecture](system_architecture.md)
- [Technical Requirements Document](technical_requirements_document.md)
- [Runbook](resolution_runbook.md)
