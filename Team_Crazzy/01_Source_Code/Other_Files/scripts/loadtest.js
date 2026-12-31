/**
 * NivaranOS — k6 load test
 * ---------------------------------------------------------------------------
 * Exercises the public and officer read paths of the running app. Writes are
 * opt-in because they create real `LIVE` grievances and can cost AI credits.
 *
 * Quick start (app already running on http://localhost:3000):
 *
 *   # reads only, 20 VUs for 1 minute (auto-loads OFFICER_DEMO_TOKEN from .env.local)
 *   npm run loadtest
 *
 *   # override the token or target without editing files
 *   OFFICER_TOKEN="..." BASE_URL="http://localhost:3000" npm run loadtest
 *
 *   # smoke / stress / spike profiles
 *   PROFILE=smoke npm run loadtest
 *   PROFILE=stress VUS=25 npm run loadtest
 *   PROFILE=spike VUS=10 npm run loadtest
 *
 *   # include grievance creation (DISPOSABLE DB ONLY)
 *   WRITE_ENABLED=true WRITE_RATE=5 npm run loadtest
 *
 * Environment
 *   BASE_URL        Target origin.                     default http://localhost:3000
 *   OFFICER_TOKEN   Officer token override.            default OFFICER_DEMO_TOKEN from .env.local
 *   OFFICER_DEMO_TOKEN  Alias for OFFICER_TOKEN.       default unset (officer routes skipped)
 *   PROFILE         smoke | load | stress | spike      default load
 *   VUS             Virtual users for browse load.     default 20
 *   DURATION        Duration for the load profile.     default 1m
 *   WRITE_ENABLED   true to add the intake scenario.   default false
 *   WRITE_RATE      Intake requests per second.        default 5
 *   WRITE_VUS       Pre-allocated intake VUs.          default 5
 *   WRITE_DURATION  Duration for the intake scenario.  default = DURATION
 *   GRIEVANCE_IDS   Comma-separated seeded IDs.        default a spread of GRV-000xx
 *   P95_MS / P99_MS Overall latency budgets in ms.     default 2000 / 5000
 *   HEALTH_P95_MS   Health probe budget.               default 1000
 *   QUEUE_P95_MS    Officer queue budget.              default 4000
 *   STATUS_P95_MS   Citizen status budget.             default 1500
 *
 * Notes
 *   - Run latency tests against a production build (`npm run build && npm start`).
 *     `next dev` compiles routes on first hit and produces 10s+ cold outliers.
 *     The smoke profile skips latency budgets for this reason.
 *   - Setup requests are tagged `phase:setup` and excluded from the latency
 *     thresholds; only `phase:run` traffic is measured.
 *   - `GET /api/v1/system/health` runs a real DB query, so it doubles as a
 *     database readiness probe under load.
 *   - Public read routes have no rate limit. `POST /api/v1/grievances` is
 *     limited to 20/min per client IP (in-process limiter keyed on
 *     `x-forwarded-for`). The intake scenario sends a random forwarded IP per
 *     request to simulate distinct citizens; do NOT point it at production.
 *   - `/analyze` is intentionally not called: it runs Gemini + RAG and costs
 *     money/time per request.
 */

import http from 'k6/http';
import { check, fail, group, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// k6 resolves open() relative to this script, so ../.env.local is the repo root
// regardless of the directory from which `npm run loadtest` is invoked.
function readDotEnv(path) {
  try {
    const text = open(path);
    const parsed = {};
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
      const eq = normalized.indexOf('=');
      if (eq < 1) continue;
      const key = normalized.slice(0, eq).trim();
      let value = normalized.slice(eq + 1).trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1);
      }
      parsed[key] = value;
    }
    return parsed;
  } catch {
    return {};
  }
}

const LOCAL_ENV = readDotEnv('../.env.local');

function env(name, fallback = '') {
  const explicit = __ENV[name];
  if (explicit !== undefined && explicit !== '') return explicit;
  const local = LOCAL_ENV[name];
  if (local !== undefined && local !== '') return local;
  return fallback;
}

const BASE_URL = env('BASE_URL', 'http://localhost:3000').replace(/\/+$/, '');
const OFFICER_TOKEN = (
  __ENV.OFFICER_TOKEN ||
  __ENV.OFFICER_DEMO_TOKEN ||
  LOCAL_ENV.OFFICER_DEMO_TOKEN ||
  ''
).trim();
const PROFILE = env('PROFILE', 'load').toLowerCase();

const VUS = Math.max(1, Number(env('VUS', 20)));
const DURATION = env('DURATION', '1m');

const WRITE_ENABLED = /^(1|true|yes)$/i.test(env('WRITE_ENABLED', ''));
const WRITE_RATE = Math.max(1, Number(env('WRITE_RATE', 5)));
const WRITE_VUS = Math.max(1, Number(env('WRITE_VUS', 5)));
const WRITE_DURATION = env('WRITE_DURATION', DURATION);

const P95_MS = Number(env('P95_MS', 2000));
const P99_MS = Number(env('P99_MS', 5000));
const HEALTH_P95_MS = Number(env('HEALTH_P95_MS', 1000));
const QUEUE_P95_MS = Number(env('QUEUE_P95_MS', 4000));
const STATUS_P95_MS = Number(env('STATUS_P95_MS', 1500));

const GRIEVANCE_IDS = env(
  'GRIEVANCE_IDS',
  'GRV-00001,GRV-00042,GRV-00100,GRV-00250,GRV-00500,GRV-00777'
)
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const OFFICER_HEADERS = OFFICER_TOKEN ? { 'x-officer-token': OFFICER_TOKEN } : {};
const QUEUE_FILTERS = ['needs_review', 'sla_risk', 'sensitive', 'repeat', 'all'];

// Simulated citizens (Nanded district talukas).
const TALUKAS = [
  'Nanded', 'Ardhapur', 'Mudkhed', 'Bhokar', 'Biloli', 'Degloor', 'Kandhar',
  'Loha', 'Naigaon', 'Hadgaon', 'Kinwat', 'Mahur', 'Dharmabad', 'Umri',
  'Himayatnagar', 'Mukhed',
];

const COMPLAINTS = [
  'The street light near the main market has been dark for four days.',
  'Garbage has not been collected from our lane this week.',
  'There is a large pothole on the road to the bus stand.',
  'The water pipeline is leaking and flooding the footpath.',
  'The public toilet near the school is blocked and unusable.',
  'Drainage water is overflowing onto the main road after rain.',
  'The community health centre has no doctor on duty today.',
  'Stray cattle are blocking the approach to the market area.',
  'The bus shelter roof is broken and does not keep out rain.',
  'A damaged electricity pole is leaning over the playground.',
];

// Reused per-request callbacks (k6 recommends creating them once).
const CREATE_EXPECTED = http.expectedStatuses(200, 201, 429);

// ---------------------------------------------------------------------------
// Custom metrics
// ---------------------------------------------------------------------------

const queueLatency = new Trend('queue_latency', true);
const statusLatency = new Trend('status_latency', true);
const healthLatency = new Trend('health_latency', true);
const createLatency = new Trend('create_latency', true);
const rateLimited = new Counter('rate_limited');
const serverErrors = new Counter('server_errors');

// ---------------------------------------------------------------------------
// Scenarios & thresholds
// ---------------------------------------------------------------------------

function browseScenario() {
  if (PROFILE === 'smoke') {
    return { executor: 'constant-vus', vus: 1, duration: '15s' };
  }
  if (PROFILE === 'stress') {
    return {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '30s', target: Math.max(2, Math.ceil(VUS / 2)) },
        { duration: '1m', target: VUS },
        { duration: '1m', target: VUS * 2 },
        { duration: '30s', target: 0 },
      ],
    };
  }
  if (PROFILE === 'spike') {
    const peak = VUS * 3;
    return {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '20s', target: 1 },
        { duration: '10s', target: peak },
        { duration: '20s', target: peak },
        { duration: '20s', target: 1 },
        { duration: '10s', target: 0 },
      ],
    };
  }
  return { executor: 'constant-vus', vus: VUS, duration: DURATION };
}

function buildScenarios() {
  const scenarios = {
    browse: {
      ...browseScenario(),
      exec: 'browse',
      tags: { scenario: 'browse' },
    },
  };

  if (WRITE_ENABLED) {
    scenarios.intake = {
      executor: 'constant-arrival-rate',
      exec: 'intake',
      rate: WRITE_RATE,
      timeUnit: '1s',
      duration: WRITE_DURATION,
      preAllocatedVUs: WRITE_VUS,
      maxVUs: Math.max(WRITE_VUS, WRITE_VUS * 4),
      tags: { scenario: 'intake' },
    };
  }

  return scenarios;
}

function buildThresholds() {
  const thresholds = {
    checks: ['rate>0.99'],
    http_req_failed: ['rate<0.01'],
    server_errors: ['count==0'],
  };

  // Smoke verifies wiring, not performance; dev-mode cold compiles dominate.
  if (PROFILE === 'smoke') return thresholds;

  thresholds['http_req_duration{phase:run}'] = [`p(95)<${P95_MS}`, `p(99)<${P99_MS}`];
  thresholds['http_req_duration{endpoint:health,phase:run}'] = [`p(95)<${HEALTH_P95_MS}`];
  thresholds['http_req_duration{endpoint:queue,phase:run}'] = [`p(95)<${QUEUE_P95_MS}`];
  thresholds['http_req_duration{endpoint:status,phase:run}'] = [`p(95)<${STATUS_P95_MS}`];
  return thresholds;
}

export const options = {
  scenarios: buildScenarios(),
  thresholds: buildThresholds(),
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  userAgent: 'NivaranOS-k6-loadtest/1.0',
  tags: { testid: 'nivaranos-loadtest' },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randFloat(min, max) {
  return Math.random() * (max - min) + min;
}

function pick(items) {
  return items[randInt(0, items.length - 1)];
}

function noteServerError(res) {
  if (res.status >= 500) serverErrors.add(1, { endpoint: res.url });
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

export function setup() {
  const meta = { officerAuth: false, seeded: false };

  const health = http.get(`${BASE_URL}/api/v1/system/health`, {
    tags: { endpoint: 'health', phase: 'setup' },
  });
  if (!check(health, { 'setup: health 200': (r) => r.status === 200 })) {
    fail(
      `App is not healthy at ${BASE_URL} (status ${health.status}). ` +
        'Start it with `npm run dev` and check NEXT_PUBLIC_SUPABASE_* / SUPABASE_SERVICE_ROLE_KEY.'
    );
  }

  if (OFFICER_TOKEN) {
    const res = http.get(`${BASE_URL}/api/v1/officer/queue?limit=1`, {
      headers: OFFICER_HEADERS,
      tags: { endpoint: 'queue', phase: 'setup' },
    });
    if (res.status === 401) {
      fail(
        'Officer token was rejected (401). Set OFFICER_TOKEN or check OFFICER_DEMO_TOKEN in .env.local.'
      );
    }
    if (res.status !== 200) {
      fail(`Officer queue probe returned ${res.status}: ${res.body}`);
    }
    meta.officerAuth = true;

    // Warm the heavier read route so its first compile is not measured.
    const incidents = http.get(`${BASE_URL}/api/v1/incidents`, {
      headers: OFFICER_HEADERS,
      tags: { endpoint: 'incidents', phase: 'setup' },
    });
    if (incidents.status !== 200) {
      console.warn(`[loadtest] incidents warm-up returned ${incidents.status}.`);
    }
  } else {
    console.warn(
      '[loadtest] No officer token — set OFFICER_TOKEN or OFFICER_DEMO_TOKEN in .env.local; ' +
        'officer queue/incidents will be skipped.'
    );
  }

  if (GRIEVANCE_IDS.length) {
    const id = GRIEVANCE_IDS[0];
    const res = http.get(`${BASE_URL}/api/v1/grievances/${id}`, {
      tags: { endpoint: 'status', phase: 'setup' },
    });
    meta.seeded = res.status === 200;
    if (!meta.seeded) {
      console.warn(
        `[loadtest] ${id} returned ${res.status} — citizen status reads will be skipped. ` +
          'Seed the database with `npm run seed:csv` or pass GRIEVANCE_IDS.'
      );
    }
  }

  if (WRITE_ENABLED) {
    console.warn('[loadtest] WRITE_ENABLED=true — this creates LIVE grievances in the target database.');
  }

  return meta;
}

export function teardown() {
  // No cleanup: created rows are ordinary live grievances. Use a disposable DB.
}

// ---------------------------------------------------------------------------
// Browse scenario — health, officer reads, citizen status
// ---------------------------------------------------------------------------

let iterations = 0;

export function browse(data) {
  iterations += 1;

  // Health is a real DB round-trip; sample it rather than hammering it.
  if (iterations % 10 === 1) {
    group('health', () => {
      const res = http.get(`${BASE_URL}/api/v1/system/health`, {
        tags: { endpoint: 'health', phase: 'run' },
      });
      healthLatency.add(res.timings.duration);
      noteServerError(res);
      check(res, {
        'health: 200': (r) => r.status === 200,
        'health: status ok': (r) => r.json('status') === 'ok',
      });
    });
  }

  if (data.officerAuth) {
    group('officer-queue', () => {
      const filter = pick(QUEUE_FILTERS);
      const limit = pick([20, 50, 100]);
      const res = http.get(
        `${BASE_URL}/api/v1/officer/queue?filter=${filter}&limit=${limit}`,
        { headers: OFFICER_HEADERS, tags: { endpoint: 'queue', phase: 'run' } }
      );
      queueLatency.add(res.timings.duration);
      noteServerError(res);
      check(res, {
        'queue: 200': (r) => r.status === 200,
        'queue: items array': (r) => Array.isArray(r.json('items')),
      });
    });

    // Heavier aggregate query; run it on a fraction of iterations.
    if (Math.random() < 0.2) {
      group('incidents', () => {
        const res = http.get(`${BASE_URL}/api/v1/incidents`, {
          headers: OFFICER_HEADERS,
          tags: { endpoint: 'incidents', phase: 'run' },
        });
        noteServerError(res);
        check(res, { 'incidents: 200': (r) => r.status === 200 });
      });
    }
  }

  if (data.seeded) {
    group('citizen-status', () => {
      const id = pick(GRIEVANCE_IDS);
      const res = http.get(`${BASE_URL}/api/v1/grievances/${id}`, {
        tags: { endpoint: 'status', phase: 'run' },
      });
      statusLatency.add(res.timings.duration);
      noteServerError(res);
      check(res, { 'status: 200': (r) => r.status === 200 });
    });
  }

  sleep(randFloat(0.2, 1.0));
}

// ---------------------------------------------------------------------------
// Intake scenario — opt-in writes
// ---------------------------------------------------------------------------

export function intake() {
  const taluka = pick(TALUKAS);
  const payload = JSON.stringify({
    complaint_text: pick(COMPLAINTS),
    language: 'en',
    broad_location_taluka: taluka,
    broad_location_locality: taluka,
  });

  const res = http.post(`${BASE_URL}/api/v1/grievances`, payload, {
    headers: {
      'Content-Type': 'application/json',
      // 8–128 chars; unique per request so retries are not deduplicated.
      'Idempotency-Key': `k6-${__VU}-${__ITER}-${Date.now()}-${randInt(1000, 9999)}`,
      // The limiter keys on client IP. Random forwarded IPs simulate distinct
      // citizens; remove this header to measure the real 20/min limit instead.
      'x-forwarded-for': `10.${randInt(1, 254)}.${randInt(1, 254)}.${randInt(1, 254)}`,
    },
    tags: { endpoint: 'create', phase: 'run' },
    responseCallback: CREATE_EXPECTED,
  });

  createLatency.add(res.timings.duration);
  noteServerError(res);

  if (res.status === 429) rateLimited.add(1);

  check(res, {
    'create: accepted': (r) => r.status === 200 || r.status === 201 || r.status === 429,
    'create: no 5xx': (r) => r.status < 500,
  });

  if (res.status === 200 || res.status === 201) {
    check(res, { 'create: has grievance_id': (r) => typeof r.json('grievance_id') === 'string' });
  }
}
