---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: src/lib/telemetry/langfuse.ts
description: OpenTelemetry LangfuseSpanProcessor with PII redaction and Next.js after() serverless flush.
---

# Telemetry (Langfuse OTEL)

Server-side OpenTelemetry instrumentation (`src/instrumentation.ts` + `src/lib/telemetry/langfuse.ts`) flushing spans asynchronously via `next/server` `after()` (`ADR-08`).

## Why this shape

- Serverless route handlers freeze immediately after HTTP response; `after(() => processor.forceFlush())` flushes spans without adding user latency.
- `maskSpanValue` and `redactPiiText` strip phone/email/Aadhaar patterns and force full redaction when `identity_hiding=true`.

## Shape

- `ensureLangfuseTelemetry()`: initializes `NodeSDK` + `LangfuseSpanProcessor` once per runtime.
- `scheduleLangfuseFlush()`: registers `after()` flush hook (safely ignored outside Next.js request contexts during unit tests).
- `withTracedSpan()`: wraps spans and attributes with PII masking.

Citations: `src/instrumentation.ts:1`, `src/lib/telemetry/langfuse.ts:17`, `src/lib/telemetry/langfuse.ts:64`, `src/lib/telemetry/langfuse.ts:113`, `src/lib/telemetry/langfuse.ts:135`.

## Connected to

- **joins:** [orchestrator](orchestrator.md), [intake-routes](../api/intake-routes.md), [officer-routes](../api/officer-routes.md)
- **looks-like-but-is-not:** Uses `@langfuse/otel` (`LangfuseSpanProcessor`), never `langfuse.flushAsync()`.

## If you change this

- **Hits:** `next.config.ts` (`serverExternalPackages`), `src/instrumentation.ts`, all traced API routes, `tests/smoke-m2.test.ts`
- **Does not hit:** Browser client bundle

## Surfaces

| Surface | Role |
|---|---|
| `src/instrumentation.ts` | Registers OTEL processor on server boot |
| Traced Route Handlers | Call `scheduleLangfuseFlush()` and `withTracedSpan()` |

## See

- Source: [langfuse.ts](../../../src/lib/telemetry/langfuse.ts)
- Boot: [instrumentation.ts](../../../src/instrumentation.ts)
