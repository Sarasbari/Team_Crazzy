# Portal test tooling

All flow, role-boundary, smoke and load tests for the five-role Paper City
portals live in this folder:

| File | Role |
|---|---|
| `config.ts` | Shared role/port map (`3000`–`3004`, `3100`–`3104`, `3600`–`3604`), base auto-detection and raw HTTP request helper. |
| `smoke.ts` | Live read-only smoke test for all five portals, injected training sessions, persona switching and cross-role/Origin/Host rejections. |
| `contract.test.ts` | Offline PGlite tests for seeded persona scopes, role operation boundaries, two-person policy approval and admin redaction. |
| `portal-seed.test.ts` | Offline Paper City seed/CSV/desk-tool contract assertions. |
| `loadtest.js` | k6 load test that spreads virtual users across the five role portals (reads by default; synthetic writes opt-in). |
| `loadtest-arrival.js` | k6 constant-arrival-rate public benchmark (Open311 reads through the demo gateway by default). |

The old single-server `scripts/loadtest.js` and `scripts/LOADTEST.md` were moved
here so test tooling has one home.

## Prerequisites

- Dependencies installed (`npm install`) and the local seed CSVs in `data/`.
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) for the load test (`k6 version`).
- Portals running. Development range (default ports `3000`–`3004`, shifted
  range `3100`–`3104` when the default range is occupied):

  ```bash
  PAPER_NO_OPEN=1 npm run dev
  ```

  QA/standalone range (`3600`–`3604`, with external AI/speech disabled):

  ```bash
  PAPER_QA=1 PAPER_NO_OPEN=1 npm run demo:all
  ```

  The smoke test and load test auto-detect `3000`, `3100` or `3600`. Pass
  `PORTAL_BASE=<base>` when using another range or to avoid probing.

## Live smoke test

```bash
npm run test:portals:smoke
PORTAL_BASE=3600 npm run test:portals:smoke
```

The smoke test is read-only and does not require a browser, officer token or
external provider key. It checks:

- all five portals render their role shell with security/cache headers and
  `/icon` served; non-citizen `/` maps to `/resolution`;
- citizen `/training/news`, `/training/cases`, `/training/features`, receipt
  tracking (and rejection of another receipt's code), and `/my-cases` pages;
- officer, department, worker and admin automatically injected sessions with
  expected scope (`800 / 79 / 10 / 800` total rows), admin redaction and
  role-scoped cases;
- safe role operations: officer `/training/incidents` and `/training/review`,
  department/worker `tasks`, admin `outcomes` and `system/health`;
- public Open311 GeoReport v2 read endpoints (`services`, masked `requests`
  list, request detail and unknown-id 404);
- valid persona switches (`Inspector`, `Lead D003`, `Crew D003`, `Asha`) and
  rejection of cross-role/unknown persona headers;
- hidden/forbidden cross-role paths, old API routes, non-JSON POSTs, encoded
  path traversal, mismatched `Host`, foreign `Origin`, disabled voice intake
  and community-route role boundaries.

## Offline contract tests

```bash
npm run test:portals
```

These use the seeded in-memory PGlite database and require no running server.
`npm run test:db` also includes them alongside the integration suite.
Standard unit/contract checks remain available through `npm test`,
`npm run lint` and `npm run typecheck`.

## Load test with k6

`loadtest.js` spreads iterations across all five portals and exercises the
portal gateways, SSR pages, training reads and role APIs. Writes are opt-in.

```bash
# Reads only, 20 VUs for 1 minute. Auto-detects the portal base.
npm run loadtest

# Explicit target / profile override.
PORTAL_BASE=3600 npm run loadtest
PROFILE=smoke npm run loadtest
PROFILE=stress VUS=25 npm run loadtest
PROFILE=spike VUS=10 npm run loadtest
```

## Profiles

| `PROFILE` | Shape | Use |
|---|---|---|
| `smoke` | 1 VU, 15s | Verify wiring and checks; skips latency budgets |
| `load` (default) | `VUS` constant for `DURATION` | Steady-state capacity |
| `stress` | ramps to `2 × VUS` | Find the breaking point |
| `spike` | jumps to `3 × VUS` | Sudden-traffic resilience |

## What it calls

Each browse iteration picks one role in balanced rotation and requests its
page plus a safe role read:

| Portal | Page | Read / API |
|---|---|---|
| Citizen (`:3000`) | `/`, `/my-cases`, `/my-cases/GRV-…` | `/training/cases` (25%), `/training/news` (25%), `/training/features` (15%), `POST /api/v1/resolution` `track` with receipt code (35%) |
| Officer (`:3001`) | `/resolution` or `/` | `POST /training/incidents` (55%), `POST /api/v1/resolution` `list` (45%) |
| Department (`:3002`) | `/resolution` or `/` | `POST /api/v1/resolution` `list` (70%) or `tasks` (30%) |
| Worker (`:3003`) | `/resolution` or `/` | `POST /api/v1/resolution` `list` (70%) or `tasks` (30%) |
| Administrator (`:3004`) | `/resolution` or `/` | `GET /api/v1/system/health` (30%), `list` (55%), `outcomes` (15%) |

The gateway injects the seeded training sessions; no `OFFICER_TOKEN` is
needed. `/api/v1/resolution` and other guarded API routes are rate-limited by
the single Next process (240/min shared across portal roles, plus route-specific
limits). Under load/stress, 429 responses are accepted as expected for API
calls and counted in `rate_limited`; `server_errors` still fails on any 5xx.
`/training/review`, voice intake and AI routes are deliberately excluded
because review computes over all 800 records and provider calls can cost
money.

## Writes (opt-in, local training DB only)

```bash
WRITE_ENABLED=true WRITE_RATE=2 npm run loadtest
```

This adds confirmed synthetic `C003` reports through the citizen `demo_intake`
route, which runs the full intake + main analysis pipeline. It only touches the
in-memory PGlite training database. Use `npm run demo:reset` or restart the
portals to discard them. Never enable writes against a non-training deployment.

When the portals are started with provider access (`PAPER_PROVIDERS=1` on the
dev gateway), each successful write makes paid Gemini calls and emits a
`nivaran.grievance.analyze` Langfuse trace. Keep tracing runs small, for example:

```bash
PROFILE=smoke WRITE_ENABLED=true WRITE_RATE=1 WRITE_DURATION=1s npm run loadtest
```

QA portals (`PAPER_QA=1`) deliberately disable providers, so writes there do not
call Gemini or emit provider spans.

## Tuning

| Variable | Default | Meaning |
|---|---|---|
| `PORTAL_BASE` | auto-detect `3000`, `3100`, `3600` | Base port of the five-portal range |
| `PROFILE` | `load` | `smoke`, `load`, `stress` or `spike` |
| `VUS` | `20` | Browse virtual users |
| `DURATION` | `1m` | Load-profile duration |
| `WRITE_ENABLED` | `false` | Enable the synthetic `demo_intake` scenario |
| `WRITE_RATE` | `2` | Demo intake requests/second |
| `WRITE_VUS` | `5` | Pre-allocated intake VUs |
| `WRITE_DURATION` | `= DURATION` | Intake duration |
| `P95_MS` / `P99_MS` | `2500` / `6000` | Overall latency budgets |
| `PAGE_P95_MS` | `2000` | HTML page p95 budget |
| `DATA_P95_MS` | `2000` | Training/health read p95 budget |
| `API_P95_MS` | `4000` | Resolution API p95 budget |
| `HEALTH_P95_MS` | `2000` | Admin health probe p95 budget |
| `WRITE_P95_MS` | `5000` | Demo intake p95 budget |

## Arrival-rate benchmark

`loadtest-arrival.js` is a separate constant-arrival-rate profile for public
traffic. It warms up for 60s and measures 120s at 50 req/s across Open311
services and masked request-list reads. Open311 reads enforce a per-IP
60 req/min policy budget, so 429 responses are expected and counted in
`rate_limited`; the profile validates arrival wiring, latency and dashboard
spikes rather than bypassing the rate limiter:

```bash
BASE_URL=http://127.0.0.1:3000 k6 run tests/portals/loadtest-arrival.js
```

It works through any demo portal gateway by default (`PUBLIC_ONLY=true`). The
optional `PUBLIC_ONLY=false` mode reads `/api/v1/officer/queue` and
`/api/v1/system/health` with `STAFF_JWT`; run that against a direct application
server because the demo portal gateway intentionally hides staff APIs (and
restricts health to the admin portal).

## Interpreting results

- Run latency profiles against the QA/standalone build
  (`PAPER_QA=1 PAPER_NO_OPEN=1 npm run demo:all`) or a production build.
  `next dev` compiles routes on first hit and produces 10s+ cold outliers;
  `PROFILE=smoke` skips latency budgets for this reason. Setup warm-up requests
  are tagged `phase:setup` and excluded from thresholds.
- k6 exits non-zero when a threshold fails. Built-in thresholds:
  - `http_req_failed < 1%`
  - `http_req_duration{phase:run}` `p(95) < P95_MS`, `p(99) < P99_MS`
  - `kind:page`, `kind:data`, `kind:api` p95 budgets
  - `endpoint:health` p95 `< HEALTH_P95_MS`
  - `checks > 99%`, `server_errors == 0` (any 5xx fails the run)
- Custom trends: `page_latency`, `data_latency`, `api_latency`,
  `health_latency`, `write_latency`; counters: `rate_limited`, `server_errors`.
  Export raw results with
  `k6 run --summary-export=loadtest-summary.json tests/portals/loadtest.js`.
