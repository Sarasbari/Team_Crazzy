import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { context, trace, SpanStatusCode, type Span, type Tracer } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import type { SpanProcessor } from "@opentelemetry/sdk-trace-base";
import type { LogRecordProcessor } from "@opentelemetry/sdk-logs";
import type { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { REDACTED_COMPLAINT_PLACEHOLDER } from "@/lib/constants/enums";
import { redactContacts } from "@/lib/privacy/redact";
import {
  createOtelExporters,
  getOtelServiceName,
} from "@/lib/telemetry/otel";
import { createHttpRequestSpanProcessor } from "@/lib/telemetry/http-spans";

const globalForTelemetry = globalThis as unknown as {
  __nivaranLangfuseProcessor?: LangfuseSpanProcessor | null;
  __nivaranOtelSdk?: NodeSDK | null;
  __nivaranOtelSpanProcessor?: SpanProcessor | null;
  __nivaranOtelLogProcessor?: LogRecordProcessor | null;
  __nivaranOtelMetricReader?: PeriodicExportingMetricReader | null;
  __nivaranTelemetryInit?: boolean;
};

export function redactPiiText(
  text: string | null | undefined,
  forceFullRedaction = false
): string {
  if (!text) return "";
  if (forceFullRedaction) return REDACTED_COMPLAINT_PLACEHOLDER;
  return redactContacts(text);
}

function maskSpanValue(data: unknown): unknown {
  if (typeof data === "string") {
    return redactPiiText(data, false);
  }
  if (Array.isArray(data)) {
    return data.map((item) => maskSpanValue(item));
  }
  if (data && typeof data === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      if (
        key === "complaint_text" &&
        (data as Record<string, unknown>).identity_hiding === true
      ) {
        out[key] = REDACTED_COMPLAINT_PLACEHOLDER;
      } else {
        out[key] = maskSpanValue(val);
      }
    }
    return out;
  }
  return data;
}

function getLangfuseBaseUrl(): string {
  return (
    process.env.LANGFUSE_BASE_URL?.trim() ||
    process.env.LANGFUSE_BASEURL?.trim() ||
    "https://cloud.langfuse.com"
  );
}

export function buildLangfuseTraceUrl(traceId: string | null | undefined): string | null {
  if (!traceId || /^0+$/.test(traceId)) return null;
  const base = getLangfuseBaseUrl().replace(/\/+$/, "");
  // Langfuse v3 serves traces under `/project/<projectId>/traces/<traceId>`.
  // The older `/trace/<traceId>` route returns 500 on Cloud, so a missing
  // project id must hide the link instead of shipping a dead one.
  const projectId = process.env.LANGFUSE_PROJECT_ID?.trim();
  if (!projectId) return null;
  return `${base}/project/${projectId}/traces/${traceId}`;
}

export function ensureLangfuseTelemetry(): LangfuseSpanProcessor | null {
  if (globalForTelemetry.__nivaranTelemetryInit) {
    return globalForTelemetry.__nivaranLangfuseProcessor ?? null;
  }
  globalForTelemetry.__nivaranTelemetryInit = true;

  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();

  let processor: LangfuseSpanProcessor | null = null;
  if (publicKey && secretKey) {
    processor = new LangfuseSpanProcessor({
      publicKey,
      secretKey,
      baseUrl: getLangfuseBaseUrl(),
      environment: process.env.NODE_ENV || "development",
      exportMode: "immediate",
      mask: ({ data }) => maskSpanValue(data),
      shouldExportSpan: ({ otelSpan }) => otelSpan.instrumentationScope.name === "langfuse-sdk",
    });
  }

  const otel = createOtelExporters();
  const spanProcessors: SpanProcessor[] = [];
  if (processor) spanProcessors.push(processor);
  if (otel.spanProcessor) {
    // Derive per-request HTTP metrics and logs from Next.js request spans so
    // every page and API route is represented in Prometheus and Loki.
    spanProcessors.push(createHttpRequestSpanProcessor());
    spanProcessors.push(otel.spanProcessor);
  }

  if (spanProcessors.length === 0 && !otel.logRecordProcessor && !otel.metricReader) {
    globalForTelemetry.__nivaranLangfuseProcessor = null;
    globalForTelemetry.__nivaranOtelSdk = null;
    return null;
  }

  const sdk = new NodeSDK({
    // Hostnames, owner, paths and process arguments do not belong in a case trace.
    autoDetectResources: false,
    ...(spanProcessors.length > 0 ? { spanProcessors } : {}),
    ...(otel.logRecordProcessor ? { logRecordProcessors: [otel.logRecordProcessor] } : {}),
    ...(otel.metricReader ? { metricReaders: [otel.metricReader] } : {}),
    serviceName: getOtelServiceName(),
  });
  sdk.start();

  globalForTelemetry.__nivaranLangfuseProcessor = processor;
  globalForTelemetry.__nivaranOtelSpanProcessor = otel.spanProcessor;
  globalForTelemetry.__nivaranOtelLogProcessor = otel.logRecordProcessor;
  globalForTelemetry.__nivaranOtelMetricReader = otel.metricReader;
  globalForTelemetry.__nivaranOtelSdk = sdk;
  return processor;
}

export function getLangfuseSpanProcessor(): LangfuseSpanProcessor | null {
  return ensureLangfuseTelemetry();
}

export async function flushLangfuse(): Promise<void> {
  const pending: Promise<unknown>[] = [];
  const enqueue = (label: string, promise: Promise<void>) => {
    pending.push(
      promise.catch((err) => {
        console.warn(`[Telemetry] ${label} forceFlush failed`, err instanceof Error ? err.name : "unknown");
      })
    );
  };

  if (globalForTelemetry.__nivaranLangfuseProcessor) {
    enqueue("langfuse", globalForTelemetry.__nivaranLangfuseProcessor.forceFlush());
  }
  if (globalForTelemetry.__nivaranOtelSpanProcessor) {
    enqueue("otlp-traces", globalForTelemetry.__nivaranOtelSpanProcessor.forceFlush());
  }
  if (globalForTelemetry.__nivaranOtelLogProcessor) {
    enqueue("otlp-logs", globalForTelemetry.__nivaranOtelLogProcessor.forceFlush());
  }
  if (globalForTelemetry.__nivaranOtelMetricReader) {
    enqueue("otlp-metrics", globalForTelemetry.__nivaranOtelMetricReader.forceFlush());
  }

  if (pending.length > 0) await Promise.allSettled(pending);
}

export function scheduleLangfuseFlush(): void {
  try {
    after(async () => {
      await flushLangfuse();
    });
  } catch {
    void flushLangfuse();
  }
}

export function getLangfuseTracer(): Tracer {
  ensureLangfuseTelemetry();
  return trace.getTracer("langfuse-sdk");
}

const langfuseScopeStorage = new AsyncLocalStorage<LangfuseScope>();

interface LangfuseScope {
  sessionId?: string;
  userId?: string;
  grievanceId?: string;
}

export function isLangfusePublicTracesEnabled(): boolean {
  return process.env.LANGFUSE_PUBLIC_TRACES?.trim() === "true";
}

export function getConfiguredLangfuseSessionId(): string | undefined {
  return process.env.LANGFUSE_SESSION_ID?.trim() || undefined;
}

export interface TracedSpanOptions {
  name: string;
  observationType?: "span" | "generation" | "tool" | "chain";
  sessionId?: string | null;
  userId?: string | null;
  isPublic?: boolean;
  attributes?: Record<string, string | number | boolean>;
  input?: unknown;
}

export async function withTracedSpan<T>(
  opts: TracedSpanOptions,
  fn: (span: Span) => Promise<T>
): Promise<{ result: T; traceId: string }> {
  const tracer = getLangfuseTracer();
  return tracer.startActiveSpan(opts.name, async (span) => {
    try {
      const inherited = langfuseScopeStorage.getStore();
      const attrGrievanceId = opts.attributes?.["nivaran.grievance_id"];
      const grievanceId =
        (typeof attrGrievanceId === "string" ? attrGrievanceId.trim() : "") ||
        inherited?.grievanceId ||
        undefined;
      const explicitSessionId = opts.sessionId?.trim() || undefined;
      const sessionId =
        getConfiguredLangfuseSessionId() ||
        explicitSessionId ||
        grievanceId ||
        inherited?.sessionId ||
        undefined;
      const userId = opts.userId?.trim() || inherited?.userId || undefined;
      const isPublic = opts.isPublic ?? isLangfusePublicTracesEnabled();

      if (opts.observationType) {
        span.setAttribute("langfuse.observation.type", opts.observationType);
      }
      if (opts.attributes) {
        for (const [k, v] of Object.entries(opts.attributes)) {
          span.setAttribute(k, v);
        }
      }
      if (sessionId) {
        span.setAttribute("session.id", sessionId);
      }
      if (userId) {
        span.setAttribute("user.id", userId);
      }
      if (!inherited && grievanceId) {
        span.setAttribute("langfuse.trace.metadata.grievance_id", grievanceId);
        span.setAttribute("langfuse.trace.tags", [grievanceId]);
      }
      if (!inherited && isPublic) {
        span.setAttribute("langfuse.trace.public", true);
      }
      if (opts.input !== undefined) {
        span.setAttribute(
          "langfuse.observation.input",
          JSON.stringify(
            Object.fromEntries(
              Object.entries(opts.input ?? {}).filter(([key]) =>
                ["grievance_id", "pre_screen_sensitive"].includes(key)
              )
            )
          )
        );
      }
      const traceId = span.spanContext().traceId;
      const scope: LangfuseScope = { sessionId, userId, grievanceId };
      const result = await langfuseScopeStorage.run(scope, () => fn(span));
      span.setStatus({ code: SpanStatusCode.OK });
      return { result, traceId };
    } catch (err) {
      span.setAttribute("error.type", "operation_failed");
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: "Operation failed",
      });
      throw err;
    } finally {
      span.end();
    }
  });
}

export function getActiveTraceId(): string | null {
  const active = trace.getSpan(context.active());
  return active?.spanContext().traceId ?? null;
}
