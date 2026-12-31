import test from "node:test";
import assert from "node:assert/strict";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { createHttpRequestSpanProcessor } from "../../Backend/lib/telemetry/http-spans";

function fakeSpan(overrides: {
  name?: string;
  attributes?: Record<string, string | number | boolean>;
  duration?: [number, number];
  traceId?: string;
}): ReadableSpan {
  const duration = overrides.duration ?? [0, 0];
  return {
    name: overrides.name ?? "POST /api/v1/resolution",
    kind: 2,
    spanContext: () => ({
      traceId: overrides.traceId ?? "1346330bff8c035c294f718bee345c71",
      spanId: "7e83536c8118dcce",
      traceFlags: 1,
    }),
    startTime: [1_700_000_000, 0],
    endTime: [1_700_000_000 + duration[0], duration[1]],
    status: { code: 0 },
    attributes: overrides.attributes ?? {},
    links: [],
    events: [],
    duration,
    ended: true,
    resource: {} as ReadableSpan["resource"],
    instrumentationScope: { name: "next.js", version: "16.5.1" },
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  } as ReadableSpan;
}

function captureLogs(run: () => void): Record<string, unknown>[] {
  const previousEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const originalLog = console.log;
  const originalError = console.error;
  const lines: string[] = [];
  const capture = (...args: unknown[]) => {
    lines.push(String(args[0]));
  };
  console.log = capture;
  console.error = capture;
  try {
    run();
  } finally {
    console.log = originalLog;
    console.error = originalError;
    if (previousEndpoint !== undefined) {
      process.env.OTEL_EXPORTER_OTLP_ENDPOINT = previousEndpoint;
    }
  }
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

test("Next.js server request spans emit http.request logs with route and trace id", () => {
  const processor = createHttpRequestSpanProcessor();
  const logs = captureLogs(() => {
    processor.onEnd(
      fakeSpan({
        name: "POST /api/v1/resolution",
        duration: [1, 250_000_000],
        attributes: {
          "next.span_type": "BaseServer.handleRequest",
          "http.method": "POST",
          "http.route": "/api/v1/resolution",
          "http.status_code": 200,
        },
      })
    );
  });

  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.event, "http.request");
  assert.equal(logs[0]!.level, "info");
  assert.equal(logs[0]!.route, "/api/v1/resolution");
  assert.equal(logs[0]!.method, "POST");
  assert.equal(logs[0]!.status, 200);
  assert.equal(logs[0]!.source, "next");
  assert.equal(logs[0]!.duration_ms, 1250);
  assert.equal(logs[0]!.trace_id, "1346330bff8c035c294f718bee345c71");
});

test("Non-request spans are ignored and 5xx requests log at error level", () => {
  const processor = createHttpRequestSpanProcessor();
  const logs = captureLogs(() => {
    processor.onEnd(
      fakeSpan({
        name: "load route module",
        attributes: {
          "next.span_type": "LoadComponents.loadRouteModule",
          "http.status_code": 500,
        },
      })
    );
    processor.onEnd(
      fakeSpan({
        name: "GET /my-cases/[id]",
        attributes: {
          "next.span_type": "BaseServer.handleRequest",
          "http.method": "GET",
          "http.route": "/my-cases/[id]",
          "http.status_code": 500,
        },
      })
    );
  });

  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.level, "error");
  assert.equal(logs[0]!.route, "/my-cases/[id]");
});
