/**
 * OpenTelemetry export to the local OTLP collector (HTTP/protobuf on :4318).
 *
 * The collector fans signals out as:
 *   traces  -> Tempo  -> Grafana (uid: tempo)
 *   logs    -> Loki   -> Grafana (uid: loki)
 *   metrics -> Prometheus -> Grafana (uid: prometheus)
 *
 * Export is enabled only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, e.g.
 * `http://127.0.0.1:4318`. Langfuse tracing stays independent and continues
 * to receive `langfuse-sdk` spans directly from `langfuse.ts`.
 */

import { context, metrics, trace, type Attributes, type Counter, type Histogram } from "@opentelemetry/api";
import { logs, SeverityNumber, type AnyValue, type AnyValueMap } from "@opentelemetry/api-logs";
import { BatchSpanProcessor, type SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { BatchLogRecordProcessor, type LogRecordProcessor } from "@opentelemetry/sdk-logs";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";

const DEFAULT_SERVICE_NAME = "nivaranos";
const INSTRUMENTATION_SCOPE = "nivaranos";
const DEFAULT_TIMEOUT_MS = 5_000;
const METRIC_EXPORT_INTERVAL_MS = 5_000;

type LogLevel = "debug" | "info" | "warn" | "error";

const SEVERITY_NUMBER: Record<LogLevel, SeverityNumber> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

export function getOtlpEndpoint(): string | null {
  if (/^(1|true|yes)$/i.test(envValue("OTEL_SDK_DISABLED") ?? "")) return null;
  const endpoint = envValue("OTEL_EXPORTER_OTLP_ENDPOINT");
  return endpoint ? endpoint.replace(/\/+$/, "") : null;
}

export function isOtelExportEnabled(): boolean {
  return getOtlpEndpoint() !== null;
}

export function getOtelServiceName(): string {
  return envValue("OTEL_SERVICE_NAME") || DEFAULT_SERVICE_NAME;
}

function resolveTimeoutMs(): number {
  const parsed = Number(envValue("OTEL_EXPORTER_OTLP_TIMEOUT"));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

export interface OtelExporters {
  spanProcessor: SpanProcessor | null;
  logRecordProcessor: LogRecordProcessor | null;
  metricReader: PeriodicExportingMetricReader | null;
}

export function createOtelExporters(): OtelExporters {
  const endpoint = getOtlpEndpoint();
  if (!endpoint) {
    return { spanProcessor: null, logRecordProcessor: null, metricReader: null };
  }

  const timeoutMillis = resolveTimeoutMs();

  const spanProcessor = new BatchSpanProcessor(
    new OTLPTraceExporter({ url: `${endpoint}/v1/traces`, timeoutMillis }),
    { scheduledDelayMillis: 1_000, exportTimeoutMillis: timeoutMillis }
  );

  const logRecordProcessor = new BatchLogRecordProcessor({
    exporter: new OTLPLogExporter({ url: `${endpoint}/v1/logs`, timeoutMillis }),
    scheduledDelayMillis: 1_000,
    exportTimeoutMillis: timeoutMillis,
  });

  const metricReader = new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter({
      url: `${endpoint}/v1/metrics`,
      timeoutMillis,
    }),
    exportIntervalMillis: METRIC_EXPORT_INTERVAL_MS,
    exportTimeoutMillis: timeoutMillis,
  });

  return { spanProcessor, logRecordProcessor, metricReader };
}

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

function toAttributeValue(value: unknown): AnyValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Mirror a structured log event to the OTLP collector. Never throws; telemetry
 * must not affect request handling.
 */
export function emitOtelLog(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown>
): void {
  if (!isOtelExportEnabled()) return;
  try {
    const attributes: AnyValueMap = {};
    for (const [key, value] of Object.entries(fields)) {
      const converted = toAttributeValue(value);
      if (converted !== undefined) attributes[key] = converted;
    }

    const spanContext = trace.getSpan(context.active())?.spanContext();
    if (spanContext?.traceId && !/^0+$/.test(spanContext.traceId)) {
      attributes.trace_id = spanContext.traceId;
      attributes.span_id = spanContext.spanId;
    }

    logs.getLogger(INSTRUMENTATION_SCOPE).emit({
      severityNumber: SEVERITY_NUMBER[level],
      severityText: level.toUpperCase(),
      body: event,
      attributes,
      context: context.active(),
    });
  } catch {
    // Swallow telemetry failures.
  }
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

interface MetricInstruments {
  logEvents: Counter;
  httpRequests: Counter;
  httpRequestDuration: Histogram;
}

let instruments: MetricInstruments | null = null;

function getInstruments(): MetricInstruments {
  if (!instruments) {
    const meter = metrics.getMeter(INSTRUMENTATION_SCOPE);
    instruments = {
      logEvents: meter.createCounter("nivaran_log_events_total", {
        description: "Structured log events emitted by the application.",
      }),
      httpRequests: meter.createCounter("nivaran_http_requests_total", {
        description: "Completed HTTP requests handled by instrumented route handlers.",
      }),
      httpRequestDuration: meter.createHistogram("nivaran_http_request_duration_ms", {
        description: "HTTP request handler duration in milliseconds.",
        unit: "ms",
      }),
    };
  }
  return instruments;
}

export function recordLogEventMetric(
  level: LogLevel,
  event: string,
  source?: string
): void {
  if (!isOtelExportEnabled()) return;
  try {
    getInstruments().logEvents.add(1, {
      level,
      event,
      ...(source ? { source } : {}),
    });
  } catch {
    // Swallow telemetry failures.
  }
}

export function recordHttpRequestMetric(params: {
  route: string;
  method: string;
  status: number;
  durationMs: number;
  source?: string;
}): void {
  if (!isOtelExportEnabled()) return;
  try {
    const { httpRequests, httpRequestDuration } = getInstruments();
    const attributes: Attributes = {
      "http.request.method": params.method,
      "http.route": params.route,
      "http.response.status_code": params.status,
      ...(params.source ? { "http.request.source": params.source } : {}),
    };
    httpRequests.add(1, attributes);
    httpRequestDuration.record(params.durationMs, attributes);
  } catch {
    // Swallow telemetry failures.
  }
}
