import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/http/guards";
import { jsonError } from "@/lib/http/responses";

/**
 * Atomic Upstash Redis REST sliding-window rate limiter (Cloudflare Workers compatible).
 *
 * Route outage policy (Task 5):
 * - Sensitive routes (`failClosed: true`: new staff sessions, AI analysis, voice intake,
 *   upload grants) return HTTP 503 when Redis is configured and unreachable.
 * - Low-risk read routes (`failClosed: false`) fall back to the bounded in-process limiter
 *   and emit `X-RateLimit-Degraded: 1`.
 *
 * Privacy: actor keys are SHA-256 hashed so raw IPs/IDs are never stored in Redis.
 */

export const ROUTE_RATE_BUDGETS = {
  "officer:session": { limit: 12, windowMs: 60_000, failClosed: true },
  "grievances:create": { limit: 20, windowMs: 60_000, failClosed: false },
  "grievances:analyze": { limit: 30, windowMs: 60_000, failClosed: true },
  "intake:voice": { limit: 10, windowMs: 60_000, failClosed: true },
  "media:upload": { limit: 15, windowMs: 60_000, failClosed: true },
  "open311:read": { limit: 60, windowMs: 60_000, failClosed: false },
  "open311:write": { limit: 10, windowMs: 60_000, failClosed: true },
  "appeals:create": { limit: 10, windowMs: 60_000, failClosed: true },
  "erasure:create": { limit: 5, windowMs: 60_000, failClosed: true },
} as const;

// Atomic sliding window using a Redis sorted set.
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local resetAt = now + window
  if #oldest >= 2 then
    resetAt = tonumber(oldest[2]) + window
  end
  return {0, 0, math.max(1, math.ceil((resetAt - now) / 1000)), resetAt}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
local remaining = math.max(0, limit - count - 1)
return {1, remaining, math.ceil(window / 1000), now + window}
`;

export async function hashActorKey(scope: string, rawActor: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${scope}:${rawActor}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `rl:${scope}:${hex.slice(0, 32)}`;
}

export function getTrustedClientIp(request: Request): string {
  // Prefer Cloudflare's edge-validated header when present.
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  return getClientIp(request);
}

export interface DistributedLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
  degraded: boolean;
  unavailable: boolean;
}

export async function checkDistributedRateLimit(params: {
  scope: string;
  actor: string;
  limit: number;
  windowMs: number;
  failClosed?: boolean;
  now?: number;
  redisUrl?: string;
  redisToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<DistributedLimitResult> {
  const now = params.now ?? Date.now();
  const url = (params.redisUrl ?? process.env.UPSTASH_REDIS_REST_URL)?.trim();
  const token = (params.redisToken ?? process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  const key = await hashActorKey(params.scope, params.actor);

  if (!url || !token) {
    const local = checkRateLimit({
      key,
      limit: params.limit,
      windowMs: params.windowMs,
      now,
    });
    return { ...local, degraded: false, unavailable: false };
  }

  const doFetch = params.fetchImpl ?? fetch;
  try {
    const member = `${now}:${crypto.randomUUID()}`;
    const res = await doFetch(`${url.replace(/\/+$/, "")}/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        SLIDING_WINDOW_LUA,
        "1",
        key,
        String(now),
        String(params.windowMs),
        String(params.limit),
        member,
      ]),
      signal: AbortSignal.timeout(1_500),
    });

    if (!res.ok) throw new Error(`Redis REST ${res.status}`);
    const body = (await res.json()) as { result?: [number, number, number, number]; error?: string };
    if (body.error || !Array.isArray(body.result) || body.result.length < 4) {
      throw new Error(body.error ?? "Invalid Redis eval response");
    }
    const [allowedFlag, remaining, retryAfterSeconds, resetAt] = body.result;
    return {
      allowed: Number(allowedFlag) === 1,
      remaining: Number(remaining),
      retryAfterSeconds: Math.max(1, Number(retryAfterSeconds)),
      resetAt: Number(resetAt),
      degraded: false,
      unavailable: false,
    };
  } catch {
    if (params.failClosed) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: 15,
        resetAt: now + 15_000,
        degraded: true,
        unavailable: true,
      };
    }
    const local = checkRateLimit({
      key,
      limit: params.limit,
      windowMs: params.windowMs,
      now,
    });
    return { ...local, degraded: true, unavailable: false };
  }
}

export interface DistributedRateLimitDecision {
  /** Present when the request must be rejected (429 or fail-closed 503). */
  response: NextResponse | null;
  /** True when Redis was configured but unreachable and fallback/logic applied. */
  degraded: boolean;
}

/** Copies the degraded fallback signal onto an otherwise allowed response. */
export function applyRateLimitHeaders<T extends NextResponse>(
  response: T,
  decision: DistributedRateLimitDecision
): T {
  if (decision.degraded) response.headers.set("X-RateLimit-Degraded", "1");
  return response;
}

export async function enforceDistributedRateLimitDecision(
  request: Request,
  scope: string,
  opts: { limit: number; windowMs: number; failClosed?: boolean; actor?: string }
): Promise<DistributedRateLimitDecision> {
  const actor = opts.actor ?? getTrustedClientIp(request);
  const result = await checkDistributedRateLimit({
    scope,
    actor,
    limit: opts.limit,
    windowMs: opts.windowMs,
    failClosed: opts.failClosed,
  });

  if (result.unavailable) {
    const res = jsonError(
      "Service temporarily busy; please retry shortly. Your draft is preserved.",
      503,
      "RATE_LIMITER_UNAVAILABLE"
    );
    res.headers.set("Retry-After", String(result.retryAfterSeconds));
    res.headers.set("X-RateLimit-Degraded", "1");
    return { response: res, degraded: true };
  }

  if (!result.allowed) {
    const res = jsonError(
      "Too many requests. Please retry after the window resets.",
      429,
      "RATE_LIMITED"
    );
    res.headers.set("Retry-After", String(result.retryAfterSeconds));
    res.headers.set("X-RateLimit-Limit", String(opts.limit));
    res.headers.set("X-RateLimit-Remaining", "0");
    if (result.degraded) res.headers.set("X-RateLimit-Degraded", "1");
    return { response: res, degraded: result.degraded };
  }

  return { response: null, degraded: result.degraded };
}

export async function enforceDistributedRateLimit(
  request: Request,
  scope: string,
  opts: { limit: number; windowMs: number; failClosed?: boolean; actor?: string }
): Promise<NextResponse | null> {
  return (await enforceDistributedRateLimitDecision(request, scope, opts)).response;
}
