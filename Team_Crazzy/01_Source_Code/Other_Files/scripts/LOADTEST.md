# Load testing with k6

`Other_Files/scripts/loadtest.js` drives the running app through its public and officer read
paths and reports latency, error rate and throughput. Writes are opt-in.

## Prerequisites

- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) installed (`k6 version`).
- The app running and healthy: `npm run dev` (or `docker compose up`), with a
  seeded database so citizen status reads resolve.
- A token for officer routes. `npm run loadtest` reads
  `OFFICER_DEMO_TOKEN` from `.env.local` automatically; `OFFICER_TOKEN=...`
  in the shell overrides it.

## Quick start

```bash
# Reads only, 20 VUs for 1 minute. Officer token comes from .env.local.
npm run loadtest

# Override token or target explicitly if needed.
OFFICER_TOKEN="..." BASE_URL=http://localhost:3000 npm run loadtest
```

If no officer token is found, officer routes are skipped (the run still
exercises health and citizen status). If the first `GRIEVANCE_IDS` entry
returns 404, status reads are skipped — run `npm run seed:csv` first.

## Profiles

| `PROFILE` | Shape | Use |
|---|---|---|
| `smoke` (or `PROFILE=smoke`) | 1 VU, 15s | Verify the script and target wiring |
| `load` (default) | `VUS` constant for `DURATION` | Steady-state capacity |
| `stress` | ramps to `2 × VUS` | Find the breaking point |
| `spike` | jumps to `3 × VUS` | Sudden-traffic resilience |

```bash
PROFILE=smoke npm run loadtest
PROFILE=stress VUS=25 npm run loadtest
PROFILE=spike VUS=10 npm run loadtest
```

## What it calls

| Endpoint | Auth | Weight |
|---|---|---|
| `GET /api/v1/system/health` | public | every 10th iteration (real DB probe) |
| `GET /api/v1/officer/queue` | `x-officer-token` | every iteration |
| `GET /api/v1/incidents` | `x-officer-token` | ~20% of iterations |
| `GET /api/v1/grievances/:id` | public | every iteration (when seeded) |
| `POST /api/v1/grievances` | public | only when `WRITE_ENABLED=true` |

`POST /api/v1/grievances/:id/analyze` is deliberately excluded: each call runs
Gemini + RAG and costs money.

## Writes (opt-in)

```bash
WRITE_ENABLED=true WRITE_RATE=5 npm run loadtest
```

This inserts real `LIVE` grievances, so use a disposable database. The create
route is limited to 20 requests/min per client IP. The script sends a random
`x-forwarded-for` per request to simulate distinct citizens; drop that header
from `intake()` to measure the limiter instead. `rate_limited` counts 429s.

## Tuning

| Variable | Default | Meaning |
|---|---|---|
| `BASE_URL` | `http://localhost:3000` | Target origin |
| `OFFICER_TOKEN` | `OFFICER_DEMO_TOKEN` from `.env.local` | Officer token override |
| `VUS` | `20` | Browse virtual users |
| `DURATION` | `1m` | Load-profile duration |
| `WRITE_ENABLED` | `false` | Enable the intake scenario |
| `WRITE_RATE` | `5` | Intake requests/second |
| `WRITE_VUS` | `5` | Pre-allocated intake VUs |
| `WRITE_DURATION` | `= DURATION` | Intake duration |
| `GRIEVANCE_IDS` | spread of seeded IDs | Status-read targets |
| `P95_MS` / `P99_MS` | `2000` / `5000` | Overall latency budgets |
| `HEALTH_P95_MS` | `1000` | Health probe budget |
| `QUEUE_P95_MS` | `4000` | Officer queue budget |
| `STATUS_P95_MS` | `1500` | Citizen status budget |

## Interpreting results

Run latency tests against a production build (`npm run build && npm start`).
`next dev` compiles routes on first hit, so cold outliers reach 10s+; the smoke
profile therefore skips latency budgets. Setup requests are tagged
`phase:setup` and excluded from thresholds.

k6 exits non-zero when a threshold fails. Built-in thresholds:

- `http_req_failed < 1%`
- `http_req_duration{phase:run} p(95) < P95_MS`, `p(99) < P99_MS`
- `checks > 99%`
- `server_errors == 0` (any 5xx fails the run)
- per-endpoint p95: health `< HEALTH_P95_MS`, queue `< QUEUE_P95_MS`,
  status `< STATUS_P95_MS`

Custom trends: `health_latency`, `queue_latency`, `status_latency`,
`create_latency`; counters: `rate_limited`, `server_errors`. Export raw results
with `k6 run --summary-export=loadtest-summary.json Other_Files/scripts/loadtest.js`.
