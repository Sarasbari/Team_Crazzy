import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";

import type { Call } from "@/lib/bot/call";
import { callPage, pageKey, pageLink } from "@/lib/bot/call-page";
import { createVoiceServer } from "@/lib/bot/voice-server";
import type { Heard } from "@/lib/bot/voice-call";

const KEY = "k".repeat(43);

async function start(t: TestContext, turn?: () => Promise<never>) {
  const calls: { phone: string; heard: (Heard | null)[]; audio: Blob[] }[] = [];
  const open = async (phone: string): Promise<Call> => {
    const seen = { phone, heard: [] as (Heard | null)[], audio: [] as Blob[] };
    calls.push(seen);
    return {
      opening: [{ text: "hello", lang: "en" }],
      hear: async (blob) => {
        seen.audio.push(blob);
        return { text: "from audio", protected: false };
      },
      turn: turn ?? (async (heard) => {
        seen.heard.push(heard);
        return { say: [{ text: "next", lang: "en" as const }], end: heard?.text === "bye" };
      }),
    };
  };
  const server = createVoiceServer({
    secret: "s".repeat(32),
    upstreamPort: 1,
    stream: { open, speak: async () => Buffer.alloc(0), allowed: () => false },
    page: callPage({
      base: "/call", key: KEY, open,
      allowed: (phone) => phone === "919876543210" || phone === "919876500000",
      speak: async (line) => Buffer.from("wav:" + line.text),
    }),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: string | Buffer, headers: Record<string, string> = {}) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-call-key": KEY, ...headers },
      body: typeof body === "string" ? body : new Uint8Array(body),
    });
    return { status: response.status, data: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const dial = (phone = "98765 43210", headers?: Record<string, string>) =>
    post("/call/start", JSON.stringify({ phone }), headers);
  return { base, post, dial, calls };
}

test("the page is served, and its script can be parsed", async (t) => {
  const { base } = await start(t);
  const response = await fetch(`${base}/call`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  const html = await response.text();
  assert.match(html, /Call Nivaran/);
  assert.doesNotThrow(() => new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1]!));
  assert.equal((await fetch(`${base}/resolution`)).status, 404);
});

test("a call needs both the secret link and a listed number", async (t) => {
  const { dial, calls } = await start(t);
  assert.equal((await dial(undefined, { "x-call-key": "" })).status, 403);
  assert.equal((await dial(undefined, { "x-call-key": "wrong" })).status, 403);
  assert.equal((await dial("9000000000")).status, 403);
  assert.equal((await dial("hello")).status, 403);
  assert.equal(calls.length, 0);
  const { status, data } = await dial();
  assert.equal(status, 200);
  assert.ok(data.id);
  assert.deepEqual(data.say, [{ text: "hello", audio: Buffer.from("wav:hello").toString("base64") }]);
  assert.equal(calls[0]!.phone, "919876543210");
});

test("typed and spoken answers both reach the caller's own call", async (t) => {
  const { dial, post, calls } = await start(t);
  const first = String((await dial()).data.id);
  const second = String((await dial("9876500000")).data.id);
  const typed = await post("/call/turn", JSON.stringify({ text: " pothole " }), { "x-call-id": first });
  assert.equal(typed.data.heard, "pothole");
  assert.equal(typed.data.end, false);
  const spoken = await post("/call/turn", Buffer.from("RIFF"), { "x-call-id": second, "content-type": "audio/wav" });
  assert.equal(spoken.data.heard, "from audio");
  assert.equal(calls[0]!.heard[0]!.text, "pothole");
  assert.equal(calls[1]!.audio[0]!.type, "audio/wav");
});

test("silence is passed on, and a finished call is forgotten", async (t) => {
  const { dial, post, calls } = await start(t);
  const id = String((await dial()).data.id);
  await post("/call/turn", JSON.stringify({ text: "" }), { "x-call-id": id });
  assert.deepEqual(calls[0]!.heard, [null]);
  assert.equal((await post("/call/turn", JSON.stringify({ text: "bye" }), { "x-call-id": id })).data.end, true);
  assert.equal((await post("/call/turn", JSON.stringify({ text: "again" }), { "x-call-id": id })).status, 409);
});

test("a failure is not described to the outside world", async (t) => {
  const { dial, post } = await start(t, async () => {
    throw new Error("database password is hunter2");
  });
  const id = String((await dial()).data.id);
  const result = await post("/call/turn", JSON.stringify({ text: "x" }), { "x-call-id": id });
  assert.equal(result.status, 500);
  assert.doesNotMatch(JSON.stringify(result.data), /hunter2/);
});

test("the link carries its own key, and only for a tunnel that reaches the server", () => {
  const env = { BOT_RECEIPT_KEY: "k".repeat(32) };
  const key = pageKey(env);
  assert.ok(key.length >= 32);
  const tunnels = [{ public_url: "https://demo.ngrok-free.dev", config: { addr: "http://localhost:3300" } }];
  assert.equal(pageLink(tunnels, 3300, key), `https://demo.ngrok-free.dev/call#${key}`);
  assert.equal(pageLink(tunnels, 3200, key), null);
});
