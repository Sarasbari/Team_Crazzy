/**
 * NivaranOS — Task 10 arrival-rate k6 benchmark profile
 *
 * Separate from tests/portals/loadtest.js (VU browse/spike).
 * Schedule: 60s warm-up (excluded) -> 120s constant-arrival-rate at 50 req/s (6,000 requests).
 * Public traffic mix (default PUBLIC_ONLY=true, works through the demo gateway):
 *   60% Open311 request list · 30% Open311 service catalog · 10% filtered request list.
 * Non-public mode (PUBLIC_ONLY=false) swaps the request list for the authenticated
 * officer queue and the filtered read for the health/readiness probe. That mode
 * needs a direct application server (not the demo portal gateway), which hides
 * staff APIs and restricts system/health to the admin portal; pass STAFF_JWT.
 *
 * Open311 read routes enforce a per-IP 60 req/min policy budget, so high-rate
 * runs expect HTTP 429 after the budget is exhausted; 200/429 are accepted and
 * rate-limited responses are counted separately so the benchmark can still
 * verify arrival-rate wiring, latency and dashboard request spikes locally.
 *
 * Usage (public mode through any demo portal gateway):
 *   BASE_URL=http://127.0.0.1:3000 k6 run tests/portals/loadtest-arrival.js
 * Usage (non-public mode against a direct app server with a staff JWT):
 *   PUBLIC_ONLY=false BASE_URL=http://127.0.0.1:3200 STAFF_JWT=... k6 run tests/portals/loadtest-arrival.js
 */
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const PUBLIC_ONLY = /^(1|true|yes)$/i.test(__ENV.PUBLIC_ONLY || 'true');
const RATE = Number(__ENV.RATE || 50);

const EXPECTED = http.expectedStatuses(200, 429);
const rateLimited = new Counter('rate_limited');

function getRead(path, endpoint) {
  const res = http.get(`${BASE_URL}${path}`, {
    headers: __ENV.STAFF_JWT ? { Authorization: `Bearer ${__ENV.STAFF_JWT}` } : {},
    tags: { endpoint },
    responseCallback: EXPECTED,
  });
  check(res, { [`${endpoint} status`]: (r) => r.status === 200 || r.status === 429 });
  if (res.status === 429) rateLimited.add(1, { endpoint });
  return res;
}

export const options = {
  scenarios: {
    warmup: {
      executor: 'constant-arrival-rate',
      rate: Math.max(5, Math.floor(RATE / 5)),
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 10,
      maxVUs: 30,
      exec: 'hit',
      tags: { phase: 'warmup' },
    },
    measured: {
      executor: 'constant-arrival-rate',
      startTime: '60s',
      rate: RATE,
      timeUnit: '1s',
      duration: '120s',
      preAllocatedVUs: 40,
      maxVUs: 150,
      exec: 'hit',
      tags: { phase: 'measured' },
    },
  },
  thresholds: {
    'dropped_iterations{scenario:measured}': ['count==0'],
    'http_req_failed{phase:measured}': ['rate<0.01'],
    'http_req_duration{endpoint:queue,phase:measured}': ['p(95)<150'],
    'http_req_duration{endpoint:services,phase:measured}': ['p(95)<150'],
    'http_req_duration{endpoint:intake,phase:measured}': ['p(95)<300'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

export function hit() {
  const bucket = Math.random();
  if (bucket < 0.6) {
    // Queue read: public Open311 list by default, authenticated officer queue otherwise.
    getRead(
      PUBLIC_ONLY
        ? '/api/v1/open311/georeport/v2/requests?limit=25'
        : '/api/v1/officer/queue?filter=all&limit=25',
      'queue',
    );
  } else if (bucket < 0.9) {
    getRead('/api/v1/open311/georeport/v2/services', 'services');
  } else {
    // Filtered read (public) or readiness probe (authenticated mode).
    getRead(
      PUBLIC_ONLY
        ? '/api/v1/open311/georeport/v2/requests?limit=5&service_code=C003'
        : '/api/v1/system/health',
      'intake',
    );
  }
}
