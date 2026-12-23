/**
 * Minimal structured logger.
 *
 * Emits one JSON object per line so logs stay greppable and machine-readable in
 * serverless environments. Never pass raw complaint text or identity fields in
 * `fields`; this logger also drops known-sensitive keys defensively.
 *
 * Events are also mirrored as OpenTelemetry log records (to Loki via the OTLP
 * collector) and counters (to Prometheus) when OTEL_EXPORTER_OTLP_ENDPOINT is set.
 */

import {
  emitOtelLog,
  recordHttpRequestMetric,
  recordLogEventMetric,
} from "@/lib/telemetry/otel";

export type LogLevel = "debug" | "info" | "warn" | "error";

const SENSITIVE_KEYS = new Set([
  "complaint_text",
  "resolution_text",
  "note",
  "reason",
  "audio",
  "authorization",
  "x-officer-token",
  "receipt_token",
  "x-receipt-token",
  "receipt_hash",
  "idempotency_key",
  "summary_en",
  "officer_rationale",
  "citizen_ack",
  "cookie",
  "apikey",
]);

function sanitize(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = "[REDACTED]";
    } else if (value instanceof Error) {
      out[key] = { name: value.name };
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function logEvent(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const safeFields = sanitize(fields);
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...safeFields,
  };
  const line = JSON.stringify(entry);

  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else if (level === "debug") {
    if (process.env.NIVARAN_DEBUG_LOGS === "true") console.debug(line);
  } else {
    console.log(line);
  }

  emitOtelLog(level, event, safeFields);
  const source =
    typeof safeFields.source === "string" ? safeFields.source : undefined;
  recordLogEventMetric(level, event, source);
}

export function logRequest(params: {
  route: string;
  method: string;
  status: number;
  durationMs: number;
  source?: string;
  fields?: Record<string, unknown>;
}): void {
  recordHttpRequestMetric({
    route: params.route,
    method: params.method,
    status: params.status,
    durationMs: params.durationMs,
    source: params.source,
  });
  logEvent(params.status >= 500 ? "error" : "info", "http.request", {
    route: params.route,
    method: params.method,
    status: params.status,
    duration_ms: params.durationMs,
    ...(params.source ? { source: params.source } : {}),
    ...(params.fields ?? {}),
  });
}
