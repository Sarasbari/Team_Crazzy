/**
 * The voice agent as a web page: a teammate opens a link on their phone, taps
 * Call and talks. No phone company is involved. Each answer is one request, so
 * it needs nothing but HTTPS. Reports confirmed here are real.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { logEvent } from "@/lib/observability/logger";
import { callerNumber, type Call } from "./call";
import { voiceSecret, type Tunnel } from "./voice-server";
import type { Heard, Line } from "./voice-call";
import { sameSecret, type Env } from "./whatsapp";

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_CALLS = 20;
const IDLE_MS = 15 * 60_000;

const PAGE = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Call Nivaran</title>
<style>
  body{font:17px/1.5 system-ui,sans-serif;max-width:32rem;margin:0 auto;padding:1rem;color:#1c1c1a}
  button,input{font:inherit;border-radius:.8rem;box-sizing:border-box}
  button{width:100%;padding:.9rem;margin-top:.5rem;border:0;background:#e4e4df;color:inherit}
  input{width:100%;padding:.8rem;border:1px solid #c9c9c2}
  #start{background:#0d7a55;color:#fff;font-weight:600}
  #hangup{background:#a8332b;color:#fff}
  button:disabled{opacity:.35}
  #log{list-style:none;padding:0}
  #log li{margin:.4rem 0;padding:.6rem .8rem;border-radius:.8rem;background:#f1f1ee}
  #log li.you{background:#dcefe6;margin-left:3rem}
  #state{font-weight:600;text-align:center}
  form{display:flex;gap:.5rem}
  form button{width:auto;margin:0}
</style>
<h1>Call Nivaran</h1>
<p>Tap <b>Call</b>, allow the microphone, and answer after each question. A report you say yes to is saved for real.</p>
<p id="number"><label>Your mobile number<input id="phone" inputmode="tel" autocomplete="tel"></label></p>
<button id="start">Call</button>
<button id="done" disabled>Done speaking</button>
<button id="hangup" disabled>Hang up</button>
<p id="state">Not connected</p>
<ul id="log"></ul>
<form id="form"><input id="text" placeholder="Or type your answer" autocomplete="off"><button>Send</button></form>
<script>
const $ = (id) => document.getElementById(id);
const key = location.hash.slice(1);
const base = location.pathname.replace(/\\/+$/, "");
let context, mic, playing, lock, take = null, callId = "", run = 0, live = false, busy = false;

if (!key) $("number").hidden = true;
try { $("phone").value = localStorage.getItem("phone") || ""; } catch {}

const state = (text) => { $("state").textContent = text; };
function add(who, text) {
  const item = document.createElement("li");
  item.className = who; item.textContent = text;
  $("log").append(item); item.scrollIntoView({ block: "nearest" });
}
async function post(path, body, type) {
  const headers = { "x-call": "1", "x-call-key": key, "x-call-id": callId, "ngrok-skip-browser-warning": "1" };
  if (type) headers["content-type"] = type;
  const response = await fetch(base + path, { method: "POST", headers, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No answer from the server");
  return data;
}
async function play(lines, id) {
  state("Nivaran is speaking");
  for (const line of lines) {
    if (id !== run) return;
    add("bot", line.text);
    if (!line.audio) continue;
    const bytes = Uint8Array.from(atob(line.audio), (c) => c.charCodeAt(0));
    const buffer = await context.decodeAudioData(bytes.buffer).catch(() => null);
    if (!buffer || id !== run) continue;
    playing = context.createBufferSource();
    playing.buffer = buffer;
    playing.connect(context.destination);
    await new Promise((resolve) => { playing.onended = resolve; playing.start(); });
  }
}
/** A 16 kHz WAV file: every phone can make it and the speech service reads it. */
function wav(chunks, rate) {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  const step = rate / 16000, count = Math.floor(all.length / step);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const ascii = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  ascii(0, "RIFF"); view.setUint32(4, 36 + count * 2, true); ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j];
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 32767, true);
  }
  return new Blob([view], { type: "audio/wav" });
}
/** Ends the recording; the answer is sent unless it is being thrown away. */
function stopListening(keep) {
  const taken = take;
  take = null;
  $("done").disabled = true;
  if (!taken || !keep) return;
  if (taken.spoke) answer(wav(taken.chunks, context.sampleRate), "audio/wav", taken.id);
  else answer(JSON.stringify({ text: "" }), "application/json", taken.id);
}
/** Takes in audio until the caller has spoken and then stayed quiet. */
function hear(samples) {
  if (!take) return;
  take.chunks.push(new Float32Array(samples));
  const ms = samples.length / context.sampleRate * 1000;
  const level = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
  take.floor = Math.min(take.floor * 1.01, level);
  take.total += ms;
  if (level > Math.min(0.1, Math.max(0.015, take.floor * 3))) { take.spoke += ms; take.quiet = 0; }
  else take.quiet += ms;
  const spoken = take.spoke > 150;
  if ((spoken && take.quiet > 1200) || (!spoken && take.total > 8000) || take.total > 25000) stopListening(true);
}
function listen(id) {
  if (!mic) { state("Type your answer below"); return; }
  take = { id, chunks: [], total: 0, spoke: 0, quiet: 0, floor: 1 };
  $("done").disabled = false;
  state("Listening, speak now");
}
async function answer(body, type, id) {
  if (!live || id !== run || busy) return;
  busy = true; state("Thinking");
  try {
    const result = await post("/turn", body, type);
    if (id !== run) return;
    if (result.heard) add("you", result.heard);
    await play(result.say, id);
    if (result.end) return end("Call ended");
    if (id === run) { busy = false; listen(id); }
  } catch (error) {
    if (id === run) end("Problem: " + error.message);
  } finally {
    busy = false;
  }
}
function end(text) {
  live = false; run++;
  stopListening(false);
  if (playing) { try { playing.stop(); } catch {} }
  if (lock) { lock.release().catch(() => {}); lock = null; }
  $("start").disabled = false; $("hangup").disabled = true;
  state(text);
}
/** The microphone and speaker must be opened by the tap itself. */
async function openAudio() {
  context = context || new (window.AudioContext || window.webkitAudioContext)();
  context.resume();
  if (mic) return;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => hear(event.inputBuffer.getChannelData(0));
    context.createMediaStreamSource(mic).connect(processor);
    processor.connect(context.destination);
  } catch {
    mic = null;
    add("bot", "The microphone is off. Open this link in Chrome or Safari and allow it, or type your answers.");
  }
}
$("start").onclick = async () => {
  $("start").disabled = true; $("log").textContent = "";
  await openAudio();
  try { localStorage.setItem("phone", $("phone").value); } catch {}
  // A locked screen would stop the call.
  if (navigator.wakeLock) navigator.wakeLock.request("screen").then((l) => { lock = l; }).catch(() => {});
  const id = ++run;
  live = true; busy = true; callId = ""; $("hangup").disabled = false; state("Connecting");
  try {
    const result = await post("/start", JSON.stringify({ phone: $("phone").value }), "application/json");
    if (id !== run) return;
    callId = result.id;
    await play(result.say, id);
    busy = false;
    if (id === run) listen(id);
  } catch (error) {
    busy = false;
    if (id === run) end(error.message);
  }
};
$("done").onclick = () => stopListening(true);
$("hangup").onclick = () => end("Call ended");
$("form").onsubmit = (event) => {
  event.preventDefault();
  const text = $("text").value.trim();
  if (!text || !live || busy) return;
  $("text").value = "";
  stopListening(false);
  answer(JSON.stringify({ text }), "application/json", run);
};
</script>`;

/** The key inside the link. Knowing it does not give away the phone socket's secret. */
export const pageKey = (env: Env): string =>
  createHmac("sha256", voiceSecret(env)).update("call-page").digest("base64url");

/** The link to share, from what ngrok reports it is serving. */
export function pageLink(tunnels: Tunnel[], port: number, key: string): string | null {
  const url = tunnels.find((t) => t.config?.addr?.endsWith(`:${port}`) && t.public_url?.startsWith("https://"))
    ?.public_url;
  return url ? `${url}/call#${key}` : null;
}

export interface PageOptions {
  /** Where the page sits, such as "/call"; empty for the root. */
  base: string;
  /** Required of every request when the page is public. */
  key?: string;
  /** Set when every call is made as one number, as on the laptop test page. */
  phone?: string;
  open: (phone: string) => Promise<Call>;
  allowed: (phone: string) => boolean;
  /** A WAV file of the line. */
  speak: (line: Line) => Promise<Buffer>;
}

export type PageHandler = (request: IncomingMessage, response: ServerResponse) => boolean;

interface LiveCall {
  call: Call;
  used: number;
  busy: boolean;
}

async function body(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error("Recording too long");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function json(raw: Buffer): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw.toString("utf8"));
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function reply(response: ServerResponse, status: number, data: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(data));
}

/** Handles the page's own requests; says false for any other path. */
export function callPage(options: PageOptions): PageHandler {
  const calls = new Map<string, LiveCall>();
  const voiced = (lines: Line[]) => Promise.all(lines.map(async (line) => ({
    text: line.text,
    audio: await options.speak(line).then((wav) => wav.toString("base64"), (error: Error) => {
      logEvent("warn", "call.speak.failed", { error: error.message });
      return null;
    }),
  })));

  async function begin(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const sent = json(await body(request));
    const phone = options.phone ?? callerNumber(String(sent.phone ?? ""));
    if (!phone || !options.allowed(phone)) return reply(response, 403, { error: "This number is not on the test list." });
    for (const [id, live] of calls) if (Date.now() - live.used > IDLE_MS) calls.delete(id);
    if (calls.size >= MAX_CALLS) return reply(response, 429, { error: "Too many calls. Try again in a few minutes." });
    const id = randomUUID();
    const call = await options.open(phone);
    calls.set(id, { call, used: Date.now(), busy: false });
    reply(response, 200, { id, say: await voiced(call.opening) });
  }

  async function turn(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const id = String(request.headers["x-call-id"] ?? "");
    const live = calls.get(id);
    if (!live || live.busy) return reply(response, 409, { error: "Tap Call to start again." });
    live.busy = true;
    try {
      const started = Date.now();
      const raw = await body(request);
      const type = request.headers["content-type"] ?? "";
      let heard: Heard | null;
      if (type.startsWith("application/json")) {
        const text = String(json(raw).text ?? "").trim();
        heard = text ? { text, protected: false } : null;
      } else {
        heard = await live.call.hear(new Blob([new Uint8Array(raw)], { type }));
      }
      const result = await live.call.turn(heard);
      if (result.end) calls.delete(id);
      const say = await voiced(result.say);
      logEvent("info", "call.turn", { ms: Date.now() - started });
      reply(response, 200, { heard: heard?.protected ? "(private)" : heard?.text ?? "", say, end: result.end });
    } finally {
      live.used = Date.now();
      live.busy = false;
    }
  }

  return (request, response) => {
    const path = (request.url ?? "").split("?", 1)[0]!;
    if (request.method === "GET" && path === (options.base || "/")) {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
      });
      response.end(PAGE);
      return true;
    }
    const action = path === `${options.base}/start` ? begin : path === `${options.base}/turn` ? turn : null;
    if (request.method !== "POST" || !action) return false;
    // A custom header cannot be sent by another website without being asked for first.
    const allowed = options.key
      ? sameSecret(String(request.headers["x-call-key"] ?? ""), options.key)
      : request.headers["x-call"] === "1";
    if (!allowed) {
      reply(response, 403, { error: "Open the link you were sent." });
      return true;
    }
    action(request, response).catch((error: unknown) => {
      logEvent("error", "call.request.failed", { error: error instanceof Error ? error.message : "unknown" });
      if (!response.headersSent) reply(response, 500, { error: "Something went wrong. Please try again." });
    });
    return true;
  };
}
