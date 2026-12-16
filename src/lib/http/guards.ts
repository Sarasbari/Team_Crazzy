import { jsonError } from "@/lib/http/responses";

/**
 * In-process fixed-window rate limiter.
 *
 * This is a defence-in-depth guard for a single serverless instance. It is not a
 * shared distributed limiter; for multi-instance deployments put a platform
 * limiter (Vercel Firewall / Upstash) in front of the public routes as well.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    "local"
  );
}

export function checkRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  now?: number;
}): RateLimitResult {
  const now = params.now ?? Date.now();
  const existing = buckets.get(params.key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + params.windowMs;
    buckets.set(params.key, { count: 1, resetAt });
    pruneIfNeeded(now);
    return {
      allowed: true,
      remaining: Math.max(0, params.limit - 1),
      retryAfterSeconds: Math.ceil(params.windowMs / 1000),
      resetAt,
    };
  }

  if (existing.count >= params.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      resetAt: existing.resetAt,
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    resetAt: existing.resetAt,
  };
}

function pruneIfNeeded(now: number): void {
  if (buckets.size <= MAX_TRACKED_KEYS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function enforceRateLimit(
  request: Request,
  scope: string,
  params: { limit: number; windowMs: number }
): ReturnType<typeof jsonError> | null {
  const key = `${scope}:${getClientIp(request)}`;
  const result = checkRateLimit({ key, ...params });
  if (result.allowed) return null;

  const response = jsonError(
    "Too many requests. Please retry after the window resets.",
    429,
    "RATE_LIMITED"
  );
  response.headers.set("Retry-After", String(result.retryAfterSeconds));
  response.headers.set("X-RateLimit-Limit", String(params.limit));
  response.headers.set("X-RateLimit-Remaining", "0");
  return response;
}

export function rejectOversizedBody(
  request: Request,
  maxBytes: number
): ReturnType<typeof jsonError> | null {
  const header = request.headers.get("content-length");
  if (!header) return null;

  const size = Number(header);
  if (!Number.isFinite(size) || size <= maxBytes) return null;

  return jsonError(
    `Request body exceeds ${maxBytes} bytes.`,
    413,
    "PAYLOAD_TOO_LARGE"
  );
}

/** Test helper — clears all in-process buckets. */
export function resetRateLimitsForTest(): void {
  buckets.clear();
}
