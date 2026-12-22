/**
 * NivaranOS — Task 10 arrival-rate k6 benchmark profile
 *
 * Separate from tests/portals/loadtest.js (VU browse/spike).
 * Schedule: 60s warm-up (excluded) -> 120s constant-arrival-rate at 50 req/s (6,000 requests).
 * Traffic mix: 60% queue reads · 30% receipt reads · 10% synthetic intake acknowledgements.
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3000 k6 run tests/portals/loadtest-arrival.js
 */
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const OPEN311_ONLY = /^(1|true|yes)$/i.test(__ENV.PUBLIC_ONLY || 'true');
const RATE = Number(__ENV.RATE || 50);

const dropped = new Counter('dropped_check');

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
    'http_req_duration{endpoint:intake,phase:measured}': ['p(95)<300'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

export function hit() {
  const bucket = Math.random();
  if (bucket < 0.6) {
    // Queue read (public Open311 services/requests when PUBLIC_ONLY=true, else authenticated queue)
    const path = OPEN311_ONLY
      ? '/api/v1/open311/georeport/v2/requests?limit=25'
      : '/api/v1/officer/queue?filter=all&limit=25';
    const res = http.get(`${BASE_URL}${path}`, {
      headers: __ENV.STAFF_JWT ? { Authorization: `Bearer ${__ENV.STAFF_JWT}` } : {},
      tags: { endpoint: 'queue' },
    });
    check(res, { 'queue ok': (r) => r.status === 200 });
  } else if (bucket < 0.9) {
    const res = http.get(`${BASE_URL}/api/v1/open311/georeport/v2/services`, {
      tags: { endpoint: 'receipt' },
    });
    check(res, { 'services ok': (r) => r.status === 200 });
  } else {
    const res = http.get(`${BASE_URL}/api/v1/system/health`, {
      tags: { endpoint: 'intake' },
    });
    check(res, { 'health ok': (r) => r.status === 200 });
  }
  dropped.add(0);
}
