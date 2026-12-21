/**
 * Turns Next.js server request spans into application HTTP metrics and logs.
 *
 * Next.js already emits one `BaseServer.handleRequest` span per incoming page
 * or route-handler request with method, route, and status attributes. This span
 * processor reuses that span so every request — not just explicitly
 * instrumented route handlers — contributes to Prometheus counters/histograms
 * and emits a structured `http.request` log (stdout + Loki) carrying the trace
 * id for Grafana trace correlation.
 */

import type { Attributes, HrTime } from "@opentelemetry/api";
import type { ReadableSpan, SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { logRequest } from "@/lib/observability/logger";

const NEXT_REQUEST_SPAN_TYPE = "BaseServer.handleRequest";

function firstString(attributes: Attributes, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = attributes[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

function firstNumber(attributes: Attributes, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = attributes[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function hrTimeToMilliseconds(hrTime: HrTime): number {
  return hrTime[0] * 1_000 + hrTime[1] / 1_000_000;
}

function requestRoute(span: ReadableSpan, method: string): string {
  const route = firstString(span.attributes, "http.route", "next.route");
  if (route) return route;

  const target = firstString(span.attributes, "http.target", "url.path");
  if (target) return target.split("?")[0] || "/";

  const name = span.name.startsWith(`${method} `)
    ? span.name.slice(method.length + 1)
    : span.name;
  return name.split("?")[0] || "/";
}

export function createHttpRequestSpanProcessor(): SpanProcessor {
  return {
    onStart() {
      // Only completed request spans are measured.
    },
    onEnd(span: ReadableSpan) {
      try {
        if (span.attributes["next.span_type"] !== NEXT_REQUEST_SPAN_TYPE) return;

        const method =
          firstString(span.attributes, "http.method", "http.request.method") ?? "GET";
        const status = firstNumber(
          span.attributes,
          "http.status_code",
          "http.response.status_code"
        );
        if (status === undefined) return;

        const traceId = span.spanContext().traceId;
        logRequest({
          route: requestRoute(span, method),
          method,
          status,
          durationMs: Math.round(hrTimeToMilliseconds(span.duration) * 1_000) / 1_000,
          source: "next",
          fields: traceId && !/^0+$/.test(traceId) ? { trace_id: traceId } : undefined,
        });
      } catch {
        // Telemetry must never affect request handling.
      }
    },
    async forceFlush() {
      // No buffered state; the batch span processor handles export flushing.
    },
    async shutdown() {
      // No buffered state.
    },
  };
}
