/**
 * Observability for the five-portal gateway process (`scripts/portals.ts`).
 *
 * The gateway serves role-specific training endpoints and guard rejections
 * directly without forwarding to Next.js. Those responses are recorded with
 * the same OTLP metrics/logs/traces as the Next app, tagged
 * `http.request.source = "gateway"`, while forwarded requests stay owned by
 * the Next.js request span processor to avoid double counting.
 */

import { existsSync, readFileSync } from "node:fs";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import type { SpanProcessor } from "@opentelemetry/sdk-trace-base";
import type { LogRecordProcessor } from "@opentelemetry/sdk-logs";
import type { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { createOtelExporters, getOtelServiceName } from "@/lib/telemetry/otel";
import { logRequest } from "@/lib/observability/logger";

const globalForGateway = globalThis as unknown as {
  __nivaranGatewayTelemetryInit?: boolean;
  __nivaranGatewayTelemetryEnabled?: boolean;
  __nivaranGatewayOtelSdk?: NodeSDK | null;
  __nivaranGatewaySpanProcessor?: SpanProcessor | null;
  __nivaranGatewayLogProcessor?: LogRecordProcessor | null;
  __nivaranGatewayMetricReader?: PeriodicExportingMetricReader | null;
};

function loadOtelEnvFile(): void {
  let text: string;
  try {
    const url = new URL("../../../.env.local", import.meta.url);
    if (!existsSync(url)) return;
    text = readFileSync(url, "utf8");
  } catch {
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = normalized.indexOf("=");
    if (eq < 1) continue;
    const key = normalized.slice(0, eq).trim();
    if (!key.startsWith("OTEL_") || process.env[key] !== undefined) continue;
    let value = normalized.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function ensureGatewayTelemetry(): boolean {
  if (globalForGateway.__nivaranGatewayTelemetryInit) {
    return globalForGateway.__nivaranGatewayTelemetryEnabled === true;
  }
  globalForGateway.__nivaranGatewayTelemetryInit = true;

  loadOtelEnvFile();
  const otel = createOtelExporters();
  if (!otel.spanProcessor && !otel.logRecordProcessor && !otel.metricReader) {
    globalForGateway.__nivaranGatewayTelemetryEnabled = false;
    return false;
  }

  const spanProcessors: SpanProcessor[] = [];
  if (otel.spanProcessor) spanProcessors.push(otel.spanProcessor);

  const sdk = new NodeSDK({
    ...(spanProcessors.length > 0 ? { spanProcessors } : {}),
    ...(otel.logRecordProcessor ? { logRecordProcessors: [otel.logRecordProcessor] } : {}),
    ...(otel.metricReader ? { metricReaders: [otel.metricReader] } : {}),
    serviceName: getOtelServiceName(),
  });
  sdk.start();

  globalForGateway.__nivaranGatewayOtelSdk = sdk;
  globalForGateway.__nivaranGatewaySpanProcessor = otel.spanProcessor;
  globalForGateway.__nivaranGatewayLogProcessor = otel.logRecordProcessor;
  globalForGateway.__nivaranGatewayMetricReader = otel.metricReader;
  globalForGateway.__nivaranGatewayTelemetryEnabled = true;
  return true;
}

export function recordGatewayRequest(params: {
  role: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
}): void {
  if (!ensureGatewayTelemetry()) return;
  const { role, method, route, status, durationMs } = params;
  const roundedDuration = Math.round(durationMs * 1_000) / 1_000;

  try {
    const tracer = trace.getTracer("nivaranos");
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - Math.max(0, roundedDuration));
    const span = tracer.startSpan(`${method} ${route}`, {
      startTime,
      attributes: {
        "http.request.method": method,
        "http.route": route,
        "http.response.status_code": status,
        "http.request.source": "gateway",
        "portal.role": role,
      },
    });
    const traceId = span.spanContext().traceId;
    context.with(trace.setSpan(context.active(), span), () => {
      logRequest({
        route,
        method,
        status,
        durationMs: roundedDuration,
        source: "gateway",
        fields: {
          portal_role: role,
          ...(traceId && !/^0+$/.test(traceId) ? { trace_id: traceId } : {}),
        },
      });
    });
    span.setStatus({
      code: status >= 500 ? SpanStatusCode.ERROR : SpanStatusCode.OK,
    });
    span.end(endTime);
  } catch {
    // Telemetry must never affect portal responses.
  }
}

export async function flushGatewayTelemetry(): Promise<void> {
  const pending: Promise<unknown>[] = [];
  if (globalForGateway.__nivaranGatewaySpanProcessor) {
    pending.push(globalForGateway.__nivaranGatewaySpanProcessor.forceFlush());
  }
  if (globalForGateway.__nivaranGatewayLogProcessor) {
    pending.push(globalForGateway.__nivaranGatewayLogProcessor.forceFlush());
  }
  if (globalForGateway.__nivaranGatewayMetricReader) {
    pending.push(globalForGateway.__nivaranGatewayMetricReader.forceFlush());
  }
  if (pending.length > 0) await Promise.allSettled(pending);
}
