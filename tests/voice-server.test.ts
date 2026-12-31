import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { WebSocket } from "ws";

import { callUrl, createVoiceServer, voiceSecret } from "@/lib/bot/voice-server";

const SECRET = "s".repeat(32);

const listen = (server: Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

async function start(t: TestContext) {
  const seen: { method?: string; url?: string; signature?: string; body: string }[] = [];
  const upstream = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    seen.push({ method: request.method, url: request.url, signature: String(request.headers["x-hub-signature-256"]), body: Buffer.concat(chunks).toString() });
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("from the app");
  });
  const upstreamPort = await listen(upstream);
  const server = createVoiceServer({
    secret: SECRET,
    upstreamPort,
    stream: { open: async () => { throw new Error("not used"); }, speak: async () => Buffer.alloc(0), allowed: () => false },
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    server.close();
    upstream.close();
  });
  return { port, seen };
}

/** Resolves "open" or "refused". */
function connect(url: string, headers?: Record<string, string>) {
  return new Promise<{ result: "open" | "refused"; socket: WebSocket }>((resolve) => {
    const socket = new WebSocket(url, { headers });
    socket.on("open", () => resolve({ result: "open", socket }));
    socket.on("error", () => resolve({ result: "refused", socket }));
  });
}

test("the call socket opens only with the secret", async (t) => {
  const { port } = await start(t);
  const base = `ws://127.0.0.1:${port}`;
  const basic = (password: string) => ({ authorization: "Basic " + Buffer.from("exotel:" + password).toString("base64") });
  for (const [url, headers, expected] of [
    [`${base}/voice/${SECRET}`, undefined, "open"],
    [`${base}/voice/${SECRET}?sample-rate=8000`, undefined, "open"],
    [`${base}/voice`, basic(SECRET), "open"],
    [`${base}/voice`, undefined, "refused"],
    [`${base}/voice`, basic("wrong"), "refused"],
    [`${base}/voice/wrong`, undefined, "refused"],
    [`${base}/anything`, undefined, "refused"],
  ] as const) {
    const { result, socket } = await connect(url, headers);
    assert.equal(result, expected, url);
    socket.terminate();
  }
});

test("a caller who is not allowed is disconnected", async (t) => {
  const { port } = await start(t);
  const { socket } = await connect(`ws://127.0.0.1:${port}/voice/${SECRET}`);
  const closed = new Promise<void>((resolve) => socket.on("close", () => resolve()));
  socket.send(JSON.stringify({ event: "start", stream_sid: "MZ1", start: { from: "+919000000000" } }));
  await closed;
});

test("only the WhatsApp webhook reaches the web app", async (t) => {
  const { port, seen } = await start(t);
  const base = `http://127.0.0.1:${port}`;
  const verify = await fetch(`${base}/api/v1/whatsapp/webhook?hub.challenge=123`);
  assert.equal(await verify.text(), "from the app");
  await fetch(`${base}/api/v1/whatsapp/webhook`, { method: "POST", headers: { "x-hub-signature-256": "sha256=abc" }, body: '{"a":1}' });
  assert.deepEqual(seen, [
    { method: "GET", url: "/api/v1/whatsapp/webhook?hub.challenge=123", signature: "undefined", body: "" },
    { method: "POST", url: "/api/v1/whatsapp/webhook", signature: "sha256=abc", body: '{"a":1}' },
  ]);
  for (const path of ["/", "/resolution", "/api/v1/resolution", "/api/v1/whatsapp/webhook/../../resolution", "/voice/" + SECRET]) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  assert.equal(seen.length, 2);
});

test("the socket secret comes from the bot key unless one is set", () => {
  const derived = voiceSecret({ BOT_RECEIPT_KEY: "k".repeat(32) });
  assert.ok(derived.length >= 32);
  assert.ok(!derived.includes("kkkk"));
  assert.equal(voiceSecret({ BOT_RECEIPT_KEY: "k".repeat(32) }), derived);
  assert.equal(voiceSecret({ VOICE_STREAM_SECRET: SECRET }), SECRET);
  assert.throws(() => voiceSecret({}));
  assert.throws(() => voiceSecret({ VOICE_STREAM_SECRET: "short" }));
});

test("the address for Exotel is built only from a tunnel that reaches the voice server", () => {
  const tunnel = (addr: string, public_url = "https://demo.ngrok-free.dev") => ({ public_url, config: { addr } });
  assert.equal(callUrl([tunnel("http://localhost:3300")], 3300, "abc"), "wss://demo.ngrok-free.dev/voice/abc");
  assert.equal(callUrl([tunnel("http://localhost:3200")], 3300, "abc"), null);
  assert.equal(callUrl([tunnel("http://localhost:33000")], 3300, "abc"), null);
  assert.equal(callUrl([tunnel("http://localhost:3300", "tcp://demo:1")], 3300, "abc"), null);
  assert.equal(callUrl([], 3300, "abc"), null);
});
