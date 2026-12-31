---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Backend/lib/telemetry/langfuse.ts
description: OpenTelemetry LangfuseSpanProcessor with PII redaction and Next.js after() serverless flush.
---

# Telemetry (Langfuse OTEL)

Optional [usage counters](../../../../Backend/lib/observability/provider-usage.ts) record numeric provider attempts independently of trace export. Leave `NIVARAN_USAGE_METRICS` unset to disable.

Server-side OpenTelemetry instrumentation (`Frontend/instrumentation.ts`, `Backend/lib/telemetry/langfuse.ts`) and structured JSON event logging (`Backend/lib/observability/logger.ts`), flushing spans asynchronously via `next/server` `after()` (`ADR-08`).

## Why this shape

- Serverless route handlers freeze immediately after HTTP response; `after(() => processor.forceFlush())` flushes spans without adding user latency.
- `maskSpanValue` and `redactPiiText` strip phone/email/Aadhaar patterns and force full redaction when `identity_hiding=true`.

## Shape

- `ensureLangfuseTelemetry()`: initializes `NodeSDK` + `LangfuseSpanProcessor` once per runtime.
- `createHttpRequestSpanProcessor()` (`Backend/lib/telemetry/http-spans.ts`): derives `nivaran_http_requests_total`, duration histograms, and `http.request` logs from Next.js `BaseServer.handleRequest` spans for every page/API request.
- `buildLangfuseTraceUrl()`: builds Langfuse v3 `/project/<LANGFUSE_PROJECT_ID>/traces/<traceId>` URLs when `LANGFUSE_PROJECT_ID` is configured.
- `scheduleLangfuseFlush()` & `withTracedSpan()`: registers `after()` flush hook and masks span PII.
- `logEvent()` / `logRequest()`: emits structured JSON logs without leaking PII.

Citations: `Frontend/instrumentation.ts:1`, `Backend/lib/telemetry/langfuse.ts:17`, `Backend/lib/telemetry/langfuse.ts:61`, `Backend/lib/telemetry/langfuse.ts:120`, `Backend/lib/telemetry/langfuse.ts:142`, `Backend/lib/observability/logger.ts:44`.

## Connected to

- **joins:** [orchestrator](orchestrator.md), [intake-routes](../api/intake-routes.md), [officer-routes](../api/officer-routes.md)
- **looks-like-but-is-not:** Uses `@langfuse/otel` (`LangfuseSpanProcessor`), never `langfuse.flushAsync()`.

## If you change this

- **Hits:** `Frontend/next.config.ts` (`serverExternalPackages`), `Frontend/instrumentation.ts`, all traced API routes, `Other_Files/tests/smoke-m2.test.ts`
- **Does not hit:** Browser client bundle

## Surfaces

| Surface | Role |
|---|---|
| `Frontend/instrumentation.ts` | Registers OTEL processor on server boot |
| Traced Route Handlers | Call `scheduleLangfuseFlush()` and `withTracedSpan()` |

## See

- Source: [langfuse.ts](../../../../Backend/lib/telemetry/langfuse.ts)
- Logger: [logger.ts](../../../../Backend/lib/observability/logger.ts)
- Boot: [instrumentation.ts](../../../../Frontend/instrumentation.ts)
