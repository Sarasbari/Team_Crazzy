import assert from "node:assert/strict";
import { test } from "node:test";
import { context, trace, type Span, type SpanContext } from "@opentelemetry/api";
import { withTracedSpan } from "../src/lib/telemetry/langfuse";

type AttrVal = string | number | boolean | string[];

interface RecordedSpan {
  name: string;
  attributes: Record<string, AttrVal>;
  ended: boolean;
}

function installFakeTracer() {
  const spans: RecordedSpan[] = [];
  let seq = 0;

  const fakeTracer = {
    startActiveSpan<T>(
      name: string,
      fnOrOpts: unknown,
      maybeCtx?: unknown,
      maybeFn?: unknown
    ): T {
      const fn = (typeof fnOrOpts === "function" ? fnOrOpts : maybeFn) as (span: Span) => T;
      const recorded: RecordedSpan = { name, attributes: {}, ended: false };
      spans.push(recorded);
      const spanCtx: SpanContext = {
        traceId: "11111111111111111111111111111111",
        spanId: (++seq).toString(16).padStart(16, "0"),
        traceFlags: 1,
      };
      const fakeSpan = {
        spanContext: () => spanCtx,
        isRecording: () => true,
        setAttribute: (key: string, value: AttrVal) => {
          recorded.attributes[key] = value;
          return fakeSpan;
        },
        setStatus: () => fakeSpan,
        end: () => {
          recorded.ended = true;
        },
      } as unknown as Span;

      const parent = (maybeCtx ?? context.active()) as ReturnType<typeof context.active>;
      const active = trace.setSpan(parent, fakeSpan);
      return context.with(active, () => fn(fakeSpan));
    },
  };

  const original = trace.getTracer;
  trace.getTracer = () => fakeTracer as unknown as ReturnType<typeof trace.getTracer>;
  return {
    spans,
    restore: () => {
      trace.getTracer = original;
    },
  };
}

test("withTracedSpan defaults session.id to grievance_id and propagates to children", async () => {
  const fake = installFakeTracer();
  const prevPublic = process.env.LANGFUSE_PUBLIC_TRACES;
  const prevSession = process.env.LANGFUSE_SESSION_ID;
  delete process.env.LANGFUSE_PUBLIC_TRACES;
  delete process.env.LANGFUSE_SESSION_ID;

  try {
    await withTracedSpan(
      {
        name: "nivaran.grievance.analyze",
        observationType: "chain",
        sessionId: "GRV-00820",
        userId: "member-uuid-1",
        attributes: {
          "langfuse.trace.name": "nivaran_grievance_analyze",
          "nivaran.grievance_id": "GRV-00820",
        },
        input: { grievance_id: "GRV-00820" },
      },
      async () => {
        await Promise.all([
          withTracedSpan(
            { name: "tool.pgvector_rag", observationType: "tool" },
            async () => "rag"
          ),
          withTracedSpan(
            { name: "tool.duplicate_engine", observationType: "tool" },
            async () => "dup"
          ),
        ]);
        await withTracedSpan(
          { name: "action.webhook_dispatch", observationType: "tool" },
          async () => "ok"
        );
      }
    );

    assert.equal(fake.spans.length, 4);
    for (const span of fake.spans) {
      assert.equal(span.attributes["session.id"], "GRV-00820");
      assert.equal(span.attributes["user.id"], "member-uuid-1");
      assert.equal(span.attributes["langfuse.trace.public"], undefined);
      assert.equal(span.ended, true);
    }
    assert.equal(fake.spans[0]?.attributes["langfuse.trace.name"], "nivaran_grievance_analyze");
    assert.equal(fake.spans[0]?.attributes["langfuse.trace.metadata.grievance_id"], "GRV-00820");
    assert.deepEqual(fake.spans[0]?.attributes["langfuse.trace.tags"], ["GRV-00820"]);
    assert.equal(fake.spans[0]?.attributes["langfuse.observation.input"], '{"grievance_id":"GRV-00820"}');
  } finally {
    fake.restore();
    if (prevPublic === undefined) delete process.env.LANGFUSE_PUBLIC_TRACES;
    else process.env.LANGFUSE_PUBLIC_TRACES = prevPublic;
    if (prevSession === undefined) delete process.env.LANGFUSE_SESSION_ID;
    else process.env.LANGFUSE_SESSION_ID = prevSession;
  }
});

test("LANGFUSE_SESSION_ID groups multiple grievances while preserving grievance_id metadata and tag", async () => {
  const fake = installFakeTracer();
  const prevSession = process.env.LANGFUSE_SESSION_ID;
  process.env.LANGFUSE_SESSION_ID = "nivaranos-demo";

  try {
    for (const id of ["GRV-00820", "GRV-00821"]) {
      await withTracedSpan(
        {
          name: "nivaran.grievance.analyze",
          observationType: "chain",
          sessionId: id,
          attributes: { "nivaran.grievance_id": id },
        },
        async () => {
          await withTracedSpan({ name: "gemini.call_1.extract_triage" }, async () => "ok");
        }
      );
    }

    assert.equal(fake.spans.length, 4);
    assert.equal(fake.spans[0]?.attributes["session.id"], "nivaranos-demo");
    assert.equal(fake.spans[0]?.attributes["langfuse.trace.metadata.grievance_id"], "GRV-00820");
    assert.deepEqual(fake.spans[0]?.attributes["langfuse.trace.tags"], ["GRV-00820"]);
    assert.equal(fake.spans[1]?.attributes["session.id"], "nivaranos-demo");
    assert.equal(fake.spans[1]?.attributes["langfuse.trace.tags"], undefined);
    assert.equal(fake.spans[2]?.attributes["session.id"], "nivaranos-demo");
    assert.equal(fake.spans[2]?.attributes["langfuse.trace.metadata.grievance_id"], "GRV-00821");
    assert.deepEqual(fake.spans[2]?.attributes["langfuse.trace.tags"], ["GRV-00821"]);
    assert.equal(fake.spans[3]?.attributes["session.id"], "nivaranos-demo");
  } finally {
    fake.restore();
    if (prevSession === undefined) delete process.env.LANGFUSE_SESSION_ID;
    else process.env.LANGFUSE_SESSION_ID = prevSession;
  }
});

test("LANGFUSE_PUBLIC_TRACES=true sets langfuse.trace.public on the root span only", async () => {
  const fake = installFakeTracer();
  const prevPublic = process.env.LANGFUSE_PUBLIC_TRACES;
  const prevSession = process.env.LANGFUSE_SESSION_ID;
  process.env.LANGFUSE_PUBLIC_TRACES = "true";
  delete process.env.LANGFUSE_SESSION_ID;

  try {
    await withTracedSpan(
      {
        name: "nivaran.grievance.analyze",
        attributes: { "nivaran.grievance_id": "GRV-00999" },
      },
      async () => {
        await withTracedSpan({ name: "gemini.call_1.extract_triage" }, async () => "ok");
      }
    );

    assert.equal(fake.spans.length, 2);
    assert.equal(fake.spans[0]?.attributes["session.id"], "GRV-00999");
    assert.equal(fake.spans[0]?.attributes["langfuse.trace.public"], true);
    assert.equal(fake.spans[1]?.attributes["session.id"], "GRV-00999");
    assert.equal(fake.spans[1]?.attributes["langfuse.trace.public"], undefined);
  } finally {
    fake.restore();
    if (prevPublic === undefined) delete process.env.LANGFUSE_PUBLIC_TRACES;
    else process.env.LANGFUSE_PUBLIC_TRACES = prevPublic;
    if (prevSession === undefined) delete process.env.LANGFUSE_SESSION_ID;
    else process.env.LANGFUSE_SESSION_ID = prevSession;
  }
});
