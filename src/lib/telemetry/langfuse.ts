import { after } from "next/server";
import { context, trace, SpanStatusCode, type Span, type Tracer } from "@opentelemetry/api";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { REDACTED_COMPLAINT_PLACEHOLDER } from "@/lib/constants/enums";

const globalForTelemetry = globalThis as unknown as {
  __nivaranLangfuseProcessor?: LangfuseSpanProcessor | null;
  __nivaranOtelSdk?: NodeSDK | null;
  __nivaranTelemetryInit?: boolean;
};

const PHONE_REGEX = /\b(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const AADHAAR_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;

export function redactPiiText(
  text: string | null | undefined,
  forceFullRedaction = false
): string {
  if (!text) return "";
  if (forceFullRedaction) return REDACTED_COMPLAINT_PLACEHOLDER;
  return text
    .replace(EMAIL_REGEX, "[REDACTED_EMAIL]")
    .replace(AADHAAR_REGEX, "[REDACTED_ID]")
    .replace(PHONE_REGEX, "[REDACTED_PHONE]");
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
  if (!publicKey || !secretKey) {
    globalForTelemetry.__nivaranLangfuseProcessor = null;
    globalForTelemetry.__nivaranOtelSdk = null;
    return null;
  }

  const processor = new LangfuseSpanProcessor({
    publicKey,
    secretKey,
    baseUrl: getLangfuseBaseUrl(),
    environment: process.env.NODE_ENV || "development",
    exportMode: "immediate",
    mask: ({ data }) => maskSpanValue(data),
    shouldExportSpan: ({ otelSpan }) => otelSpan.instrumentationScope.name === "langfuse-sdk",
  });

  const sdk = new NodeSDK({
    spanProcessors: [processor],
  });
  sdk.start();

  globalForTelemetry.__nivaranLangfuseProcessor = processor;
  globalForTelemetry.__nivaranOtelSdk = sdk;
  return processor;
}

export function getLangfuseSpanProcessor(): LangfuseSpanProcessor | null {
  return ensureLangfuseTelemetry();
}

export async function flushLangfuse(): Promise<void> {
  const processor = ensureLangfuseTelemetry();
  if (!processor) return;
  try {
    await processor.forceFlush();
  } catch (err) {
    console.warn("[Langfuse] forceFlush failed", err instanceof Error ? err.name : "unknown");
  }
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

export interface TracedSpanOptions {
  name: string;
  observationType?: "span" | "generation" | "tool" | "chain";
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
      if (opts.observationType) {
        span.setAttribute("langfuse.observation.type", opts.observationType);
      }
      if (opts.attributes) {
        for (const [k, v] of Object.entries(opts.attributes)) {
          span.setAttribute(k, v);
        }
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
      const result = await fn(span);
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
