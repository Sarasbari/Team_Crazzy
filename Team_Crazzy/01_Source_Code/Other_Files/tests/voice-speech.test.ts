import assert from "node:assert/strict";
import { test } from "node:test";

import { callerNumber } from "@/lib/bot/call";
import { speak } from "@/lib/bot/speech";

test("caller numbers are read however the phone network writes them", () => {
  for (const raw of ["9876543210", "09876543210", "919876543210", "+91 98765 43210", "0919876543210"]) {
    assert.equal(callerNumber(raw), "919876543210", raw);
  }
  for (const raw of ["", "12345", "1234567890", "442071234567", "anonymous"]) {
    assert.equal(callerNumber(raw), null, raw);
  }
});

test("speech is asked for in phone quality and the caller's language", async () => {
  const sent: { url: string; body: Record<string, unknown>; key: string }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)), key: new Headers(init.headers).get("api-subscription-key")! });
    return Response.json({ audios: [Buffer.from("RIFF-test").toString("base64")] });
  }) as typeof fetch;
  const audio = await speak({ text: "नमस्कार", lang: "mr" }, { SARVAM_API_KEY: "test-key" }, fetcher);
  assert.equal(audio.toString(), "RIFF-test");
  assert.equal(sent[0]!.url, "https://api.sarvam.ai/text-to-speech");
  assert.deepEqual(sent[0]!.body, { text: "नमस्कार", target_language_code: "mr-IN", model: "bulbul:v3", speech_sample_rate: 8000 });
  assert.equal(sent[0]!.key, "test-key");
});

test("a failed speech request is an error, not silence", async () => {
  const fetcher = (async () => new Response("no", { status: 402 })) as typeof fetch;
  await assert.rejects(speak({ text: "hi", lang: "en" }, { SARVAM_API_KEY: "k" }, fetcher), /402/);
  await assert.rejects(speak({ text: "hi", lang: "en" }, {}, fetcher), /SARVAM_API_KEY/);
});
