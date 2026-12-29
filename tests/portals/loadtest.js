/**
 * NivaranOS — five-portal k6 load test
 * ---------------------------------------------------------------------------
 * Exercises the role-specific Paper City portals:
 *   citizen    :3000  ·  officer :3001  ·  department :3002
 *   worker     :3003  ·  admin    :3004
 * (with shifted 3100–3104 or QA 3600–3604 ranges auto-detected).
 *
 * The default run is read-only. It drives HTML pages, public training reads,
 * injected role sessions and safe role reads. Writes are opt-in and only use
 * the local disposable training database.
 *
 * Quick start (portals already running with `npm run dev` or QA):
 *
 *   npm run loadtest                       # reads only, 20 VUs for 1 minute
 *   PROFILE=smoke npm run loadtest         # wiring smoke, skips latency budgets
 *   PROFILE=stress VUS=25 npm run loadtest
 *   PROFILE=spike VUS=10 npm run loadtest
 *   PORTAL_BASE=3600 npm run loadtest      # explicit QA portal range
 *   WRITE_ENABLED=true WRITE_RATE=2 npm run loadtest
 *
 * Environment
 *   PORTAL_BASE     Base port of the five-portal range. default auto-detect
 *                   3000, 3100, 3600 (set explicitly for a custom range).
 *   PROFILE         smoke | load | stress | spike           default load
 *   VUS             Virtual users for browse load.          default 20
 *   DURATION        Duration for the load profile.          default 1m
 *   WRITE_ENABLED   true to add synthetic demo_intake.      default false
 *   WRITE_RATE      Demo intakes per second.                default 2
 *   WRITE_VUS       Pre-allocated intake VUs.               default 5
 *   WRITE_DURATION  Duration for the intake scenario.       default = DURATION
 *   P95_MS / P99_MS Overall latency budgets in ms.          default 2500 / 6000
 *   PAGE_P95_MS     HTML page budget.                       default 2000
 *   DATA_P95_MS     Training/health read budget.            default 2000
 *   API_P95_MS      Resolution API budget.                  default 4000
 *   HEALTH_P95_MS   Admin health probe budget.              default 2000
 *   WRITE_P95_MS    Demo intake budget.                     default 5000
 *
 * Notes
 *   - The portal gateway injects the seeded training sessions; no officer
 *     token is needed. Keep Host set to 127.0.0.1:<portal port> — k6 does this
 *     from the URL automatically. Do not add a foreign Origin header.
 *   - `/api/v1/resolution` has a 240 req/min in-process limit shared by the
 *     portal's single Next process. Under load or stress, 429 is expected for
 *     API reads/writes: those requests use expectedStatuses(200, 429) and the
 *     `rate_limited` counter records them. HTML and training reads are not
 *     rate-limited.
 *   - `/training/review` and voice routes are intentionally excluded from the
 *     browse scenario because review computes over all 800 synthetic records
 *     and provider calls can cost money. `/training/incidents`,
 *     `/training/news`, `/training/cases` and `/video`-free pages are read-only
 *     and safe.
 *   - `WRITE_ENABLED=true` calls confirmed `demo_intake`, which runs the full
 *     intake + main analysis pipeline. On a provider-enabled dev gateway
 *     (`PAPER_PROVIDERS=1`) each successful write makes paid Gemini calls and
 *     emits a `nivaran.grievance.analyze` Langfuse trace. Use a low rate and
 *     short `WRITE_DURATION` when tracing; QA portals disable providers.
 *   - Run latency profiles against the QA/standalone build:
 *     `PAPER_QA=1 PAPER_NO_OPEN=1 npm run demo:all`. `next dev` compiles routes
 *     on first hit and produces cold outliers; PROFILE=smoke skips latency
 *     budgets for that reason.
 *   - Setup requests are tagged `phase:setup` and excluded from thresholds.
 */

import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { randomBytes } from 'k6/crypto';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// k6 resolves open() relative to this script, so ../../.env.local is the repo
// root regardless of the directory from which `npm run loadtest` is invoked.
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

const LOCAL_ENV = readDotEnv('../../.env.local');

function env(name, fallback = '') {
  const explicit = __ENV[name];
  if (explicit !== undefined && explicit !== '') return explicit;
  const local = LOCAL_ENV[name];
  if (local !== undefined && local !== '') return local;
  return fallback;
}

const CONFIGURED_BASE = env('PORTAL_BASE', '');
const BASE_CANDIDATES = CONFIGURED_BASE
  ? [Number(CONFIGURED_BASE)]
  : [3000, 3100, 3600];
const PROFILE = env('PROFILE', 'load').toLowerCase();

const VUS = Math.max(1, Number(env('VUS', 20)));
const DURATION = env('DURATION', '1m');

const WRITE_ENABLED = /^(1|true|yes)$/i.test(env('WRITE_ENABLED', ''));
const WRITE_RATE = Math.max(1, Number(env('WRITE_RATE', 2)));
const WRITE_VUS = Math.max(1, Number(env('WRITE_VUS', 5)));
const WRITE_DURATION = env('WRITE_DURATION', DURATION);

const P95_MS = Number(env('P95_MS', 2500));
const P99_MS = Number(env('P99_MS', 6000));
const PAGE_P95_MS = Number(env('PAGE_P95_MS', 2000));
const DATA_P95_MS = Number(env('DATA_P95_MS', 2000));
const API_P95_MS = Number(env('API_P95_MS', 4000));
const HEALTH_P95_MS = Number(env('HEALTH_P95_MS', 2000));
const WRITE_P95_MS = Number(env('WRITE_P95_MS', 5000));

const ROLES = ['citizen', 'officer', 'department', 'worker', 'admin'];
const ROLE_OFFSET = { citizen: 0, officer: 1, department: 2, worker: 3, admin: 4 };

const PAGE_ACCEPT = 'text/html,application/xhtml+xml';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const OFFICER_FILTERS = ['all', 'ROUTING', 'ASSIGNED', 'VERIFY', 'RESPONSE', 'due', 'exceptions'];
const DEPARTMENT_FILTERS = ['all', 'ASSIGNED', 'ACKNOWLEDGED', 'QUALITY', 'due', 'exceptions'];
const WORKER_FILTERS = ['all', 'ALLOCATED', 'STARTED', 'RETURNED', 'BLOCKED', 'QUALITY', 'due'];
const ADMIN_FILTERS = ['all', 'CLOSED', 'DISPUTED', 'BLOCKED', 'due', 'exceptions'];
const LIST_LIMITS = [10, 25, 50, 100];

const COMPLAINTS = [
  'The street light near the main market has been dark for four days.',
  'Garbage has not been collected from our lane this week.',
  'There is a large pothole on the road to the bus stand.',
  'The water pipeline is leaking and flooding the footpath.',
  'Drainage water is overflowing onto the main road after rain.',
  'The community health centre has no doctor on duty today.',
  'Stray cattle are blocking the approach to the market area.',
];

// Reused per-request callbacks (k6 recommends creating them once).
const EXPECTED_API = http.expectedStatuses(200, 429);
const EXPECTED_INTAKE = http.expectedStatuses(200, 429);

// ---------------------------------------------------------------------------
// Custom metrics
// ---------------------------------------------------------------------------

const pageLatency = new Trend('page_latency', true);
const dataLatency = new Trend('data_latency', true);
const apiLatency = new Trend('api_latency', true);
const healthLatency = new Trend('health_latency', true);
const writeLatency = new Trend('write_latency', true);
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
  thresholds['http_req_duration{kind:page,phase:run}'] = [`p(95)<${PAGE_P95_MS}`];
  thresholds['http_req_duration{kind:data,phase:run}'] = [`p(95)<${DATA_P95_MS}`];
  thresholds['http_req_duration{kind:api,phase:run}'] = [`p(95)<${API_P95_MS}`];
  thresholds['http_req_duration{endpoint:health,phase:run}'] = [`p(95)<${HEALTH_P95_MS}`];
  if (WRITE_ENABLED) {
    thresholds['http_req_duration{endpoint:demo_intake,phase:run}'] = [`p(95)<${WRITE_P95_MS}`];
  }
  return thresholds;
}

export const options = {
  scenarios: buildScenarios(),
  thresholds: buildThresholds(),
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  userAgent: 'NivaranOS-k6-portal-loadtest/2.0',
  tags: { testid: 'nivaranos-portal-loadtest' },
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

function origin(base, role) {
  return 'http://127.0.0.1:' + (base + ROLE_OFFSET[role]);
}

function portalUrl(base, role, path) {
  return origin(base, role) + path;
}

function safeJson(res) {
  try {
    return res.json();
  } catch {
    return null;
  }
}

function noteServerError(res, endpoint) {
  if (res.status === 0 || res.status >= 500) {
    serverErrors.add(1, { endpoint: endpoint || res.url });
  }
}

function hex(bytes) {
  const view = new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < view.length; i++) {
    out += ('0' + view[i].toString(16)).slice(-2);
  }
  return out;
}

function uuid() {
  const bytes = randomBytes(16);
  const view = new Uint8Array(bytes);
  view[6] = (view[6] & 0x0f) | 0x40;
  view[8] = (view[8] & 0x3f) | 0x80;
  const h = hex(bytes);
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    h.slice(12, 16),
    h.slice(16, 20),
    h.slice(20),
  ].join('-');
}

function probeBase(base) {
  return ROLES.every((role) => {
    const res = http.get(portalUrl(base, role, '/'), {
      headers: { Accept: PAGE_ACCEPT },
      timeout: '30s',
      tags: { endpoint: 'probe', phase: 'setup' },
    });
    return res.status === 200 && typeof res.body === 'string' && res.body.length > 5000;
  });
}

function warm(base, role, path, method, body) {
  const url = portalUrl(base, role, path);
  const params = {
    headers: method === 'POST' ? JSON_HEADERS : { Accept: PAGE_ACCEPT },
    tags: { endpoint: 'warm', phase: 'setup' },
    timeout: '30s',
  };
  const res = method === 'POST' ? http.post(url, body, params) : http.get(url, params);
  if (res.status !== 200) {
    console.warn('[loadtest] warm-up ' + role + ' ' + path + ' returned ' + res.status);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

export function setup() {
  let base = null;
  for (const candidate of BASE_CANDIDATES) {
    if (!Number.isInteger(candidate) || candidate < 1) {
      fail(`PORTAL_BASE must be a port number, got "${CONFIGURED_BASE}".`);
    }
    if (probeBase(candidate)) {
      base = candidate;
      break;
    }
  }
  if (base === null) {
    fail(
      CONFIGURED_BASE
        ? `Portal base ${CONFIGURED_BASE} did not respond on all five role ports. ` +
            'Start the portals or set PORTAL_BASE to 3000/3100/3600.'
        : 'No running Paper City portals found on 3000–3004, 3100–3104 or 3600–3604. ' +
            'Start them with `PAPER_NO_OPEN=1 npm run dev` or the QA launcher.',
    );
  }

  // Warm pages and safe reads so dev-mode first compiles stay out of phase:run.
  warm(base, 'citizen', '/', 'GET');
  warm(base, 'citizen', '/my-cases', 'GET');
  warm(base, 'citizen', '/training/features', 'GET');
  warm(base, 'citizen', '/training/news', 'GET');
  for (const role of ['officer', 'department', 'worker', 'admin']) {
    warm(base, role, '/resolution', 'GET');
    warm(
      base,
      role,
      '/api/v1/resolution',
      'POST',
      JSON.stringify({
        op: 'list',
        filter: 'all',
        offset: 0,
        limit: 10,
        search: '',
      }),
    );
  }
  warm(base, 'officer', '/training/incidents', 'POST', '{}');
  warm(base, 'admin', '/api/v1/system/health', 'GET');
  warm(base, 'department', '/api/v1/resolution', 'POST', JSON.stringify({ op: 'tasks' }));

  const casesRes = http.get(portalUrl(base, 'citizen', '/training/cases'), {
    headers: { Accept: 'application/json' },
    timeout: '30s',
    tags: { endpoint: 'citizen_cases', phase: 'setup' },
  });
  let cases = [];
  if (casesRes.status === 200) {
    const parsed = safeJson(casesRes);
    if (Array.isArray(parsed)) {
      cases = parsed
        .filter((row) => row && typeof row.id === 'string' && typeof row.secret === 'string')
        .map((row) => ({ id: row.id, secret: row.secret }));
    }
  }
  if (cases.length === 0) {
    fail(
      `Citizen training receipts unavailable at ${portalUrl(base, 'citizen', '/training/cases')} ` +
        `(status ${casesRes.status}). Start a seeded Paper City portal instance.`,
    );
  }

  if (WRITE_ENABLED) {
    console.warn(
      '[loadtest] WRITE_ENABLED=true — synthetic demo_intake writes will be added ' +
        `to the disposable training database at base ${base}.`,
    );
  }

  return { base, cases: cases.slice(0, 12), speech: false };
}

export function teardown() {
  // No cleanup: demo_intake writes only to the in-memory PGlite seed. Use
  // `npm run demo:reset` (or restart) to discard them.
}

// ---------------------------------------------------------------------------
// Browse scenario — all five portals, balanced per VU / iteration
// ---------------------------------------------------------------------------

export function browse(data) {
  const base = data.base;
  const role = ROLES[(__ITER + __VU) % ROLES.length];

  if (role === 'citizen') browseCitizen(base, data);
  else if (role === 'officer') browseOfficer(base);
  else if (role === 'department') browseDepartment(base);
  else if (role === 'worker') browseWorker(base);
  else browseAdmin(base);

  sleep(randFloat(0.2, 1.0));
}

function getPage(base, role, path, marker, checkName) {
  const res = http.get(portalUrl(base, role, path), {
    headers: { Accept: PAGE_ACCEPT },
    tags: { endpoint: `${role}_page`, kind: 'page', phase: 'run', role },
  });
  pageLatency.add(res.timings.duration);
  noteServerError(res, `${role}_page`);
  check(res, {
    [`${checkName}: 200`]: (r) => r.status === 200,
    [`${checkName}: html`]: (r) =>
      typeof r.body === 'string' &&
      r.body.includes('Nivaran') &&
      r.body.includes(marker),
  });
}

function browseCitizen(base, data) {
  const pages = ['/', '/my-cases', `/my-cases/${data.cases[0].id}`];
  const page = pages[(__ITER + __VU) % pages.length];
  if (page === '/') {
    getPage(base, 'citizen', '/', 'My Cases', 'citizen home');
  } else if (page === '/my-cases') {
    getPage(base, 'citizen', '/my-cases', 'pc-book', 'citizen casebook');
  } else {
    getPage(base, 'citizen', page, 'pc-book', 'citizen case');
  }

  const roll = Math.random();
  if (roll < 0.25) {
    const res = http.get(portalUrl(base, 'citizen', '/training/cases'), {
      headers: { Accept: 'application/json' },
      tags: { endpoint: 'citizen_cases', kind: 'data', phase: 'run', role: 'citizen' },
    });
    dataLatency.add(res.timings.duration);
    noteServerError(res, 'citizen_cases');
    check(res, {
      'citizen cases: 200': (r) => r.status === 200,
      'citizen cases: array': (r) => {
        const body = safeJson(r);
        return Array.isArray(body) && body.length > 0;
      },
    });
  } else if (roll < 0.50) {
    const res = http.get(portalUrl(base, 'citizen', '/training/news'), {
      headers: { Accept: 'application/json' },
      tags: { endpoint: 'citizen_news', kind: 'data', phase: 'run', role: 'citizen' },
    });
    dataLatency.add(res.timings.duration);
    noteServerError(res, 'citizen_news');
    check(res, {
      'citizen news: 200': (r) => r.status === 200,
      'citizen news: array': (r) => {
        const body = safeJson(r);
        return Array.isArray(body) && body.length > 0;
      },
    });
  } else if (roll < 0.65) {
    const res = http.get(portalUrl(base, 'citizen', '/training/features'), {
      headers: { Accept: 'application/json' },
      tags: { endpoint: 'citizen_features', kind: 'data', phase: 'run', role: 'citizen' },
    });
    dataLatency.add(res.timings.duration);
    noteServerError(res, 'citizen_features');
    check(res, {
      'citizen features: 200': (r) => r.status === 200,
      'citizen features: boolean': (r) => {
        const body = safeJson(r);
        return !!body && typeof body.speech === 'boolean';
      },
    });
  } else {
    const item = pick(data.cases);
    const res = http.post(
      portalUrl(base, 'citizen', '/api/v1/resolution'),
      JSON.stringify({ op: 'track', report: item.id }),
      {
        headers: { ...JSON_HEADERS, 'x-receipt-token': item.secret },
        tags: { endpoint: 'citizen_track', kind: 'api', phase: 'run', role: 'citizen' },
        responseCallback: EXPECTED_API,
      },
    );
    apiLatency.add(res.timings.duration);
    noteServerError(res, 'citizen_track');
    if (res.status === 429) rateLimited.add(1, { endpoint: 'citizen_track' });
    check(res, {
      'citizen track: 200 or 429': (r) => r.status === 200 || r.status === 429,
      'citizen track: report': (r) => {
        if (r.status !== 200) return true;
        const body = safeJson(r);
        return !!body && body.report === item.id;
      },
    });
  }
}

function staffList(base, role, filters) {
  const filter = pick(filters);
  const offset = pick([0, 10, 25, 50]);
  const limit = pick(LIST_LIMITS);
  const res = http.post(
    portalUrl(base, role, '/api/v1/resolution'),
    JSON.stringify({ op: 'list', filter, offset, limit, search: '' }),
    {
      headers: JSON_HEADERS,
      tags: { endpoint: `${role}_list`, kind: 'api', phase: 'run', role },
      responseCallback: EXPECTED_API,
    },
  );
  apiLatency.add(res.timings.duration);
  noteServerError(res, `${role}_list`);
  if (res.status === 429) rateLimited.add(1, { endpoint: `${role}_list` });
  check(res, {
    [`${role} list: 200 or 429`]: (r) => r.status === 200 || r.status === 429,
    [`${role} list: role and cases`]: (r) => {
      if (r.status !== 200) return true;
      const body = safeJson(r);
      return !!body && body.role === role && Array.isArray(body.cases);
    },
  });
}

function staffPage(base, role) {
  const path = (__ITER + __VU) % 5 === 0 ? '/' : '/resolution';
  getPage(base, role, path, 'pc-staff', `${role} desk`);
}

function browseOfficer(base) {
  staffPage(base, 'officer');
  if (Math.random() < 0.55) {
    const res = http.post(
      portalUrl(base, 'officer', '/training/incidents'),
      '{}',
      {
        headers: JSON_HEADERS,
        tags: { endpoint: 'officer_incidents', kind: 'data', phase: 'run', role: 'officer' },
      },
    );
    dataLatency.add(res.timings.duration);
    noteServerError(res, 'officer_incidents');
    check(res, {
      'officer incidents: 200': (r) => r.status === 200,
      'officer incidents: array': (r) => Array.isArray(safeJson(r)),
    });
  } else {
    staffList(base, 'officer', OFFICER_FILTERS);
  }
}

function staffTasks(base, role) {
  const res = http.post(
    portalUrl(base, role, '/api/v1/resolution'),
    JSON.stringify({ op: 'tasks' }),
    {
      headers: JSON_HEADERS,
      tags: { endpoint: `${role}_tasks`, kind: 'api', phase: 'run', role },
      responseCallback: EXPECTED_API,
    },
  );
  apiLatency.add(res.timings.duration);
  noteServerError(res, `${role}_tasks`);
  if (res.status === 429) rateLimited.add(1, { endpoint: `${role}_tasks` });
  check(res, {
    [`${role} tasks: 200 or 429`]: (r) => r.status === 200 || r.status === 429,
    [`${role} tasks: array`]: (r) => r.status !== 200 || Array.isArray(safeJson(r)),
  });
}

function browseDepartment(base) {
  staffPage(base, 'department');
  if (Math.random() < 0.7) staffList(base, 'department', DEPARTMENT_FILTERS);
  else staffTasks(base, 'department');
}

function browseWorker(base) {
  staffPage(base, 'worker');
  if (Math.random() < 0.7) staffList(base, 'worker', WORKER_FILTERS);
  else staffTasks(base, 'worker');
}

function adminHealth(base) {
  const res = http.get(portalUrl(base, 'admin', '/api/v1/system/health'), {
    headers: { Accept: 'application/json' },
    tags: { endpoint: 'health', kind: 'data', phase: 'run', role: 'admin' },
  });
  healthLatency.add(res.timings.duration);
  dataLatency.add(res.timings.duration);
  noteServerError(res, 'health');
  check(res, {
    'health: 200': (r) => r.status === 200,
    'health: database ok': (r) => {
      const body = safeJson(r);
      return !!body && body.status === 'ok' && !!body.checks && body.checks.database === 'ok';
    },
  });
}

function adminOutcomes(base) {
  const res = http.post(
    portalUrl(base, 'admin', '/api/v1/resolution'),
    JSON.stringify({
      op: 'outcomes',
      from: '2020-01-01',
      to: '2030-12-31',
      source: 'SYNTHETIC_DEMO',
    }),
    {
      headers: JSON_HEADERS,
      tags: { endpoint: 'admin_outcomes', kind: 'api', phase: 'run', role: 'admin' },
      responseCallback: EXPECTED_API,
    },
  );
  apiLatency.add(res.timings.duration);
  noteServerError(res, 'admin_outcomes');
  if (res.status === 429) rateLimited.add(1, { endpoint: 'admin_outcomes' });
  check(res, {
    'admin outcomes: 200 or 429': (r) => r.status === 200 || r.status === 429,
    'admin outcomes: metrics': (r) => {
      if (r.status !== 200) return true;
      const body = safeJson(r);
      return !!body && typeof body.reports === 'number' && Array.isArray(body.breakdown);
    },
  });
}

function browseAdmin(base) {
  staffPage(base, 'admin');
  const roll = Math.random();
  if (roll < 0.30) adminHealth(base);
  else if (roll < 0.85) staffList(base, 'admin', ADMIN_FILTERS);
  else adminOutcomes(base);
}

// ---------------------------------------------------------------------------
// Intake scenario — opt-in synthetic writes to the disposable training DB
// ---------------------------------------------------------------------------

export function intake(data) {
  const receipt = hex(randomBytes(32));
  const payload = JSON.stringify({
    op: 'demo_intake',
    confirmed: true,
    description: pick(COMPLAINTS),
    category: 'C003',
    key: uuid(),
  });
  const res = http.post(
    portalUrl(data.base, 'citizen', '/api/v1/resolution'),
    payload,
    {
      headers: { ...JSON_HEADERS, 'x-receipt-token': receipt },
      tags: { endpoint: 'demo_intake', kind: 'api', phase: 'run', role: 'citizen' },
      responseCallback: EXPECTED_INTAKE,
    },
  );
  writeLatency.add(res.timings.duration);
  apiLatency.add(res.timings.duration);
  noteServerError(res, 'demo_intake');
  if (res.status === 429) rateLimited.add(1, { endpoint: 'demo_intake' });

  check(res, {
    'intake: 200 or 429': (r) => r.status === 200 || r.status === 429,
    'intake: no 5xx': (r) => r.status < 500,
    'intake: report id': (r) => {
      if (r.status !== 200) return true;
      const body = safeJson(r);
      return !!body && typeof body.report === 'string' && /^GRV-\d+$/.test(body.report);
    },
  });
}
