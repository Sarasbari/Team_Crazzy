import assert from "node:assert/strict";
import { test } from "node:test";

import type { Call } from "@/lib/bot/call";
import { toWav } from "@/lib/bot/speech";
import type { Heard, Line } from "@/lib/bot/voice-call";
import { voiceStream, type StreamDeps } from "@/lib/bot/voice-stream";
import { frames, silence, speech } from "./voice-audio";

interface Sent {
  event: string;
  stream_sid: string;
  media?: { payload: string };
  mark?: { name: string };
}

function fake(overrides: Partial<StreamDeps> & { endAfter?: number } = {}) {
  const sent: Sent[] = [];
  const heard: (Heard | null)[] = [];
  const audio: Blob[] = [];
  const opened: string[] = [];
  let closed = 0;
  const call: Call = {
    opening: [{ text: "hello", lang: "en" }],
    hear: async (blob) => {
      audio.push(blob);
      return { text: "pothole", protected: false };
    },
    turn: async (answer) => {
      heard.push(answer);
      return { say: [{ text: "next question", lang: "en" }], end: heard.length >= (overrides.endAfter ?? 99) };
    },
  };
  const spoken: Line[] = [];
  const stream = voiceStream({ send: (data) => void sent.push(JSON.parse(data)), close: () => void closed++ }, {
    open: async (phone) => {
      opened.push(phone);
      return call;
    },
    speak: async (line) => {
      spoken.push(line);
      return toWav(speech(1000), 8000);
    },
    allowed: (phone) => phone === "919876543210",
    pause: async () => {},
    ...overrides,
  });
  const event = (name: string, extra: Record<string, unknown> = {}) =>
    stream.receive(JSON.stringify({ event: name, stream_sid: "MZ1", ...extra }));
  const start = (from = "+919876543210") =>
    event("start", { start: { stream_sid: "MZ1", from, media_format: { sample_rate: "8000" } } });
  /** Exotel echoes a mark once the audio before it has played. */
  const played = () => event("mark", { mark: sent.filter((m) => m.event === "mark").at(-1)!.mark });
  const say = async (...pieces: Buffer[]) => {
    for (const frame of frames(...pieces)) await event("media", { media: { payload: frame.toString("base64") } });
  };
  return { stream, sent, heard, audio, opened, spoken, event, start, played, say, closed: () => closed };
}

test("the greeting is sent as phone audio and followed by a mark", async () => {
  const f = fake();
  await f.start();
  assert.deepEqual(f.opened, ["919876543210"]);
  const media = f.sent.filter((m) => m.event === "media");
  assert.ok(media.length > 1);
  for (const message of media) {
    assert.equal(message.stream_sid, "MZ1");
    assert.equal(Buffer.from(message.media!.payload, "base64").length % 320, 0);
  }
  assert.equal(Buffer.concat(media.map((m) => Buffer.from(m.media!.payload, "base64"))).length, 16_000);
  assert.equal(f.sent.at(-1)!.event, "mark");
});

test("sound while the bot is speaking is ignored", async () => {
  const f = fake();
  await f.start();
  await f.say(speech(500), silence(1500));
  assert.equal(f.audio.length, 0);
});

test("after the greeting has played, an answer is transcribed and replied to", async () => {
  const f = fake();
  await f.start();
  await f.played();
  await f.say(speech(500), silence(1500));
  assert.equal(f.audio.length, 1);
  assert.equal(f.audio[0]!.type, "audio/wav");
  assert.equal(f.heard[0]!.text, "pothole");
  assert.equal(f.spoken.at(-1)!.text, "next question");
  assert.equal(f.closed(), 0);
});

test("silence is passed on as nothing heard, without asking the speech service", async () => {
  const f = fake();
  await f.start();
  await f.played();
  await f.say(silence(8100));
  assert.deepEqual(f.heard, [null]);
  assert.equal(f.audio.length, 0);
});

test("the call is closed only after the goodbye has played", async () => {
  const f = fake({ endAfter: 1 });
  await f.start();
  await f.played();
  await f.say(speech(500), silence(1500));
  assert.equal(f.closed(), 0);
  await f.played();
  assert.equal(f.closed(), 1);
});

test("an unlisted or unreadable number hears nothing and is hung up", async () => {
  for (const from of ["+919000000000", "anonymous"]) {
    const f = fake();
    await f.start(from);
    assert.equal(f.closed(), 1, from);
    assert.equal(f.sent.length, 0);
    assert.deepEqual(f.opened, []);
  }
});

test("if the playback mark never returns, the bot starts listening anyway", async () => {
  const f = fake({ markGraceMs: 10, speak: async () => toWav(speech(20), 8000) });
  await f.start();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await f.say(speech(500), silence(1500));
  assert.equal(f.audio.length, 1);
});

test("if speech fails, the call keeps listening", async () => {
  const f = fake({ speak: async () => Promise.reject(new Error("no credit")) });
  await f.start();
  await f.say(speech(500), silence(1500));
  assert.equal(f.audio.length, 1);
});

test("nothing more is sent once the caller hangs up", async () => {
  const f = fake();
  await f.start();
  await f.played();
  await f.event("stop", { stop: { reason: "call ended" } });
  const before = f.sent.length;
  await f.say(speech(500), silence(1500));
  assert.equal(f.sent.length, before);
  assert.equal(f.audio.length, 0);
});

test("broken or unknown messages are ignored", async () => {
  const f = fake();
  await f.stream.receive("not json");
  await f.stream.receive("null");
  await f.event("connected");
  await f.event("media", {});
  await f.event("dtmf", { dtmf: { digit: "1" } });
  assert.equal(f.sent.length, 0);
  assert.equal(f.closed(), 0);
});
