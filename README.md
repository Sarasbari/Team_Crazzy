# NivaranOS — Policy-Governed Agentic Grievance Redressal

[Public Marathi judge trace](https://cloud.langfuse.com/project/cmx2ujl48026vad0dhooc8pcs/traces/8a53d68e04b0747358e62bac561eb814) · Synthetic Kinwat voice intake, 800 indexed records, duplicate review and successful Gemini narration. [Dispatch example and rehearsal](docs/AGENTIC_REHEARSAL.md)

Multilingual voice/text intake + deterministic Category Master policy (`C001–C030`) + cross-language RAG/incident grouping + transactional DB/webhook dispatch + dual observability (**Langfuse + OpenTelemetry/Grafana**) for Nanded District (synthetic demo dataset).

## Stack
- **App:** Next.js `16.5.1` (App Router, Turbopack), React `19.3.1`, TypeScript `7`, Tailwind CSS v4, shadcn/ui, `motion/react`
- **DB / Vector / Search:** Supabase PostgreSQL + `pgvector` (`0.8.7`, `halfvec(768)` partial HNSW for public RAG) + `pg_trgm` + `simple` FTS + PostGIS (`supabase/migrations_pg_extensions/202612230101_ext_postgis.sql`, extension-only)
- **AI:** `gemini-3.5-flash-lite` (primary), `gemini-3.8-flash` (fallback), `gemini-embedding-001` (`768d`); override via `GEMINI_PRIMARY_MODEL` / `GEMINI_FALLBACK_MODEL`
- **Voice:** Sarvam `saaras:v4` (REST `multipart/form-data`, ≤30s audio, 50 Nanded `keyterms`)
- **Edge / Storage / Limits (Feature-Flagged):** Cloudflare R2 pure Web Crypto SigV4 adapter (`NIVARAN_R2_ENABLED`), Upstash Redis sliding-window limiter (`UPSTASH_REDIS_REST_*`), async AI queue (`NIVARAN_ASYNC_ANALYZE`)
- **Observability:** Langfuse (`LangfuseSpanProcessor` + `after()` `forceFlush`) + OpenTelemetry OTLP/HTTP (`otel.ts` & edge-safe redacted `otel-edge.ts`) → Tempo, Loki, Prometheus, Grafana

## API & Open311 Endpoints
| Method & Path | Auth / Privacy | Purpose |
| --- | --- | --- |
| `POST /api/v1/intake/voice` | Public (10/min rate-limited, fail-closed 503) | Sarvam `saaras:v4` STT + deterministic dictation cleanup |
| `POST /api/v1/grievances` | Verified citizen JWT | Persist-first intake (`GRV-00801+`), idempotency key |
| `POST /api/v1/grievances/[id]/analyze` | Receipt or staff (`?async=1` when flagged) | Safety → Call 1 → RAG → Dup → SLA → Policy Gate → Call 2 |
| `GET /api/v1/officer/queue` | Staff (`resolution_members` RBAC) | Global LIVE-first sort, keyset `cursor` + legacy `offset` |
| `POST /api/v1/grievances/[id]/{assign,review,unmask}` | Staff + audit log | Transactional assignment, review, audited unmask |
| `POST /api/v1/grievances/[id]/appeal` | Receipt holder (30d `Asia/Kolkata`, excl. cutoff) | Formal appellate review separate from repair disputes |
| `POST /api/v1/media/presign` | Receipt/staff (`NIVARAN_R2_ENABLED=true`) | Short-lived private R2 quarantine upload grant |
| `POST /api/v1/citizen/erasure` | Receipt holder | Idempotent DPDP anonymization, job cancel, `erasure_ledger` |
| `GET /api/v1/open311/georeport/v2/services` | Public | Open311 catalog (`C001–C030`) |
| `GET / POST /api/v1/open311/georeport/v2/requests` | Public masked GET / verified citizen POST | Allowlisted non-sensitive status (`public_request_id` UUID) |
| `GET /api/v1/open311/georeport/v2/requests/[id]` | Public masked | Same privacy rules as list endpoint |
| `POST /api/v1/mock-webhook/MOCK-WEBHOOK-D001..D020` | Internal outbox | Native zero-tunnel mock webhook receiver |

## Privacy, Retention & Rollback
- **Staff sign-in:** the resolution desks (officer, department, worker, admin) ask for a username and password; see [Staff sign-in](docs/resolution_runbook.md#staff-sign-in).
- **Zero Live Demo Token:** `OFFICER_DEMO_TOKEN` is strictly rejected when `NODE_ENV=production`. Staff access uses verified Supabase Auth JWTs checked live against `resolution_members` (`officer`, `department`, `worker`, `admin` — no parallel role table).
- **Proposed Retention Schedule (pending legal sign-off):** Hot grievances/media: **1 year post-closure** (`scripts/archive-cold-data.ts --dry-run` → private R2 NDJSON). Open appeals/holds excluded. `erasure_ledger` replayed before restoring archives.
- **Inline Media Backfill:** Run `npx tsx scripts/migrate-media-to-r2.ts --dry-run` before `--apply`. Legacy inline columns remain readable during rollback.
- **Deployment Boundary (Cloudflare):** Native `sharp` does not run on Cloudflare `workerd`; run photo processing on Node/Cloudflare Images and keep `otel-edge.ts` (HTTP/fetch OTLP) on Workers.

## Feature Flags (All OFF by Default)
- `NIVARAN_R2_ENABLED=true` — enable `/api/v1/media/presign` private R2 uploads
- `NIVARAN_ASYNC_ANALYZE=true` — enable `?async=1` `202 Accepted` durable job enqueue
- `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — enable distributed sliding-window limits (sensitive routes fail closed with `503` on outage)

## Setup & Commands
```bash
npm install
cp .env.example .env.local
supabase db push                     # runs supabase/migrations/ (27 portable files)
# On full Postgres/Supabase with PostGIS enabled, also apply:
# supabase/migrations_pg_extensions/202612230101_ext_postgis.sql
# Or, using DATABASE_URL from .env.local (idempotent):
npm run aws:supabase -- --extensions
npm run seed:csv
npm run seed:embeddings
```

```bash
npm run dev          # Five seeded Paper City tabs (isolated non-production training)
npm run dev:live     # Signed-in app with configured database on 127.0.0.1:3200
npm run typecheck    # TypeScript 7 check
npm run lint         # ESLint check
npm test             # Unit/contract suites (tests/*.test.ts)
npm run test:db      # Real-Postgres PGlite tests (42/42 portable migrations + RPCs + RLS)
npm run build        # Production Next.js build
python -I map/_tools/links.py .
```

## AWS EKS Deployment
```bash
npm run aws:status   # Read-only cluster/cost status
npm run aws:up       # Create ephemeral EKS + ECR + LB controller + metrics-server
npm run aws:supabase -- --dry-run
npm run aws:supabase -- --seed --provision   # Migrations + seed + hosted-demo fixtures
npm run aws:image    # Build/push app image with public NEXT_PUBLIC_* build args
npm run aws:secret   # Apply nivaran-app-secrets from .env.local + private demo JSON
npm run aws:alb      # Apply manifests and ALB Ingress (HTTP dev or HTTPS with ACM)
npm run aws:down     # Delete cluster and billable ALB/node resources
```
See [`deploy/k8s/README.md`](deploy/k8s/README.md), [`deploy/eks/README.md`](deploy/eks/README.md), and the [AWS deployment plan](docs/aws_b2_kubernetes_deployment_plan.md).

## Load Testing
- Portal VU smoke/load: `PROFILE=smoke npm run loadtest` (`tests/portals/loadtest.js`)
- Arrival-rate profile (60s warm-up + 120s at 50 req/s): `BASE_URL=http://127.0.0.1:3000 k6 run tests/portals/loadtest-arrival.js`

## Automatic answers, notices and alerts
- **Auto-resolution (ADR-11):** only information requests in `C013`, `C014`, `C015`, `C019`, `C022`, `C025`. The model may judge intent, a reported problem vetoes it, and each fixed answer links an official page (no department has reviewed the wording). The case waits for the citizen to confirm or dispute. Problem reports, sensitive cases and low-confidence cases go to people.
- **Audit:** AI actions are logged as `AI_SYSTEM` with model, confidence, timestamp and reasoning.
- **Email/WhatsApp:** opt-in from the receipt page. Each key moment has its own wording; WhatsApp is used only when the case needs attention, is completed or is escalated. Citizen messages carry only the report number and are never sent for protected reports. Without credentials or a contact they are recorded as simulated. Contacts are deleted 7 days after closure.
- **Officer alerts:** escalations (email and WhatsApp) and deadline warnings (email) go to `NOTIFY_OFFICER_EMAIL` and `NOTIFY_OFFICER_PHONE`. They carry no complaint text, and for protected reports only the report number. Every message, citizen or officer, goes only to addresses in `NOTIFY_ALLOWLIST_*`.
- **Demo deadline:** `npm run demo:expire -- GRV-00810` makes one citizen-filed report overdue, so a missed-deadline escalation can be shown on the live database.
- **Proactive alerts:** a server timer runs deadline alerts, escalations, reminders, webhook retries and message delivery every 60s (`NIVARAN_SCHEDULER_SECONDS`, `0` disables). `.github/workflows/maintenance.yml` is the backup for hosts that stop idle processes.

## Core Invariants & Disclaimers
- **No Silent Drops:** `POST /api/v1/grievances` commits Postgres row (`GRV-00801+`) before AI runs.
- **Policy Authority & No AI Auto-Close:** `C001–C030` overrides LLM; sensitive (`C010`, `C017`, `C018`, `C026`, `C030`) and live cases are never auto-closed by AI.
- **Pending External Verification:** Live Cloudflare `workerd` deploy, Supabase staging + PostGIS push, live Upstash Redis / R2 bucket tests, and 2–5 min demo video require live provider credentials before claiming production readiness.
- **Synthetic Disclaimer:** Seed contacts (`is_real_contact=false`, `.invalid` emails, `MOCK-WEBHOOK-D001..D020`) and 800 history rows (`data_origin='SYNTHETIC_DEMO'`) are synthetic.
