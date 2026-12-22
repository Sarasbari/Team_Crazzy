import assert from "node:assert/strict";
import test from "node:test";
import type { GoogleGenAI } from "@google/genai";
import { scoreImageWithGeminiVision } from "@/lib/ai/vision";
import { evaluateMediaAuthenticity } from "@/lib/engines/media-authenticity";
import { POST as mediaCheckPost } from "@/app/api/v1/media/check/route";
import { setSupabaseAdminForTest } from "@/lib/db/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

test("Gemini Vision rejects spoofed bytes before calling provider", async () => {
  let called = false;
  const fakeClient = {
    models: {
      async generateContent() {
        called = true;
        return { text: "{}" };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await scoreImageWithGeminiVision({
    bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
    mimeType: "image/png",
    clientOverride: fakeClient,
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "INVALID_IMAGE_BYTES");
  assert.equal(called, false);
});

test("Gemini Vision falls back on error and never triggers auto-reject", async () => {
  const failingClient = {
    models: {
      async generateContent() {
        throw new Error("provider outage");
      },
    },
  } as unknown as GoogleGenAI;

  const res = await scoreImageWithGeminiVision({
    bytes: VALID_PNG,
    mimeType: "image/png",
    clientOverride: failingClient,
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "VISION_UNAVAILABLE");

  // Missing vision score + missing EXIF still yields PASS (never silently drops).
  const gate = evaluateMediaAuthenticity({
    grievanceId: "GRV-00801",
    sha256: "a".repeat(64),
    phash: null,
    exifStatus: "MISSING",
    c2paStatus: "MISSING",
    visionSyntheticRisk: null,
  });
  assert.equal(gate.state, "PASS");
});

test("Gemini Vision high synthetic_risk parses strictly and routes to REVIEW_HUMAN", async () => {
  const okClient = {
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            synthetic_risk: 0.91,
            civic_issue_visible: true,
            matches_category_hint: true,
            signals: ["Over-smooth AI texture", "Inconsistent shadow angle"],
            summary: "Outdoor pipe image shows visual anomalies worth human review.",
          }),
        };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await scoreImageWithGeminiVision({
    bytes: VALID_PNG,
    mimeType: "image/png",
    expectedCategoryHint: "C003 Pipeline leakage",
    clientOverride: okClient,
  });
  assert.equal(res.ok, true);
  assert.equal(res.assessment.synthetic_risk, 0.91);

  const gate = evaluateMediaAuthenticity({
    grievanceId: "GRV-00801",
    sha256: "b".repeat(64),
    phash: null,
    exifStatus: "PRESENT",
    c2paStatus: "MISSING",
    visionSyntheticRisk: res.assessment.synthetic_risk,
  });
  assert.equal(gate.state, "REVIEW_HUMAN");
});

test("POST /api/v1/media/check returns 401 when unauthenticated and 400 on spoofed file bytes", async () => {
  const prevHook = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  const prevToken = process.env.OFFICER_DEMO_TOKEN;
  const prevRedisUrl = process.env.UPSTASH_REDIS_REST_URL;
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  process.env.OFFICER_DEMO_TOKEN = "vision-test-officer";
  delete process.env.UPSTASH_REDIS_REST_URL;
  setSupabaseAdminForTest({
    auth: { async getUser() { return { data: { user: null }, error: new Error("no") }; } },
    async rpc() { return { data: [], error: null }; },
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async limit() { return { data: [], error: null }; },
      };
    },
  } as unknown as SupabaseClient);

  try {
    const anonForm = new FormData();
    anonForm.append("file", new File([VALID_PNG], "p.png", { type: "image/png" }));
    const unauth = await mediaCheckPost(
      new Request("http://localhost/api/v1/media/check", { method: "POST", body: anonForm })
    );
    assert.equal(unauth.status, 401);

    const badForm = new FormData();
    badForm.append("file", new File([new Uint8Array(16)], "spoof.png", { type: "image/png" }));
    const spoofed = await mediaCheckPost(
      new Request("http://localhost/api/v1/media/check", {
        method: "POST",
        headers: { "x-officer-token": "vision-test-officer" },
        body: badForm,
      })
    );
    assert.equal(spoofed.status, 400);
  } finally {
    setSupabaseAdminForTest(null);
    process.env.NIVARAN_ENABLE_TEST_DB_HOOK = prevHook;
    process.env.OFFICER_DEMO_TOKEN = prevToken;
    process.env.UPSTASH_REDIS_REST_URL = prevRedisUrl;
  }
});
