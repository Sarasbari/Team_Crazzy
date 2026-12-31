/**
 * One phone call over Exotel's Voicebot WebSocket: audio in, audio out.
 * Turn by turn: the bot speaks, waits for the line to say it has played, then
 * listens until the caller stops. Sound made while the bot speaks is ignored.
 */
import { logEvent } from "@/lib/observability/logger";
import { callerNumber, type Call } from "./call";
import { feed, startListening, type Listening } from "./listening";
import { fromWav, toWav } from "./speech";
import type { Line } from "./voice-call";

export interface StreamSocket {
  send: (data: string) => void;
  close: () => void;
}
export interface StreamDeps {
  open: (phone: string) => Promise<Call>;
  /** A WAV file of the line at the call's sample rate. */
  speak: (line: Line, rate: number) => Promise<Buffer>;
  allowed: (phone: string) => boolean;
  pause?: (ms: number) => Promise<unknown>;
  /** How long after audio should have played to stop waiting for its mark. */
  markGraceMs?: number;
}

const RATES = new Set([8000, 16000, 24000]);
const FRAMES_PER_SECOND = 50;
/** 200 ms of audio in each message. */
const FRAMES_PER_MESSAGE = 10;
/** Audio sent far ahead of playback is dropped by Exotel. */
const LEAD_MS = 2_000;
const MARK_GRACE_MS = 2_000;
const MAX_CALL_MS = 10 * 60_000;

interface Message {
  event?: unknown;
  stream_sid?: unknown;
  start?: { from?: unknown; media_format?: { sample_rate?: unknown } };
  media?: { payload?: unknown };
  mark?: { name?: unknown };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parse(raw: string): Message | null {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" ? (value as Message) : null;
  } catch {
    return null;
  }
}

export function voiceStream(socket: StreamSocket, deps: StreamDeps) {
  const pause = deps.pause ?? sleep;
  let phase: "waiting" | "busy" | "speaking" | "listening" | "done" = "waiting";
  let call: Call | undefined;
  let streamId = "";
  let rate = 8000;
  let listening: Listening = startListening(rate);
  let turns = 0;
  /** The mark whose echo ends the current speech, and what follows it. */
  let awaiting: { name: string; hangUp: boolean; timer: NodeJS.Timeout } | undefined;
  let limit: NodeJS.Timeout | undefined;
  // Read through a function: the caller can hang up during any await.
  const over = () => phase === "done";

  const finish = () => {
    phase = "done";
    clearTimeout(awaiting?.timer);
    clearTimeout(limit);
    awaiting = undefined;
  };
  const hangUp = () => {
    if (over()) return;
    finish();
    socket.close();
  };
  const listen = () => {
    listening = startListening(rate);
    phase = "listening";
  };
  const afterSpeech = (end: boolean) => (end ? hangUp() : listen());

  const spoken = () => {
    if (!awaiting || over()) return;
    const { hangUp: end, timer } = awaiting;
    clearTimeout(timer);
    awaiting = undefined;
    afterSpeech(end);
  };

  async function say(lines: Line[], end: boolean): Promise<void> {
    const audio = await Promise.all(lines.map((line) => deps.speak(line, rate).then(fromWav).catch((error: Error) => {
      logEvent("warn", "call.speak.failed", { error: error.message });
      return null;
    })));
    if (over()) return;
    const pcm = Buffer.concat(audio.filter((part) => part !== null));
    if (!pcm.length) return afterSpeech(end);

    phase = "speaking";
    const frame = (rate / FRAMES_PER_SECOND) * 2;
    const size = frame * FRAMES_PER_MESSAGE;
    const started = Date.now();
    const ms = (bytes: number) => (bytes / 2 / rate) * 1_000;
    for (let at = 0; at < pcm.length; at += size) {
      const piece = pcm.subarray(at, at + size);
      // Exotel plays whole 20 ms frames.
      const whole = piece.length % frame ? Buffer.concat([piece, Buffer.alloc(frame - (piece.length % frame))]) : piece;
      socket.send(JSON.stringify({ event: "media", stream_sid: streamId, media: { payload: whole.toString("base64") } }));
      const ahead = ms(at + size) - (Date.now() - started);
      if (ahead > LEAD_MS) await pause(ahead - LEAD_MS);
      if (over()) return;
    }
    const name = `turn-${++turns}`;
    const left = Math.max(0, ms(pcm.length) - (Date.now() - started));
    const timer = setTimeout(spoken, left + (deps.markGraceMs ?? MARK_GRACE_MS));
    timer.unref();
    awaiting = { name, hangUp: end, timer };
    socket.send(JSON.stringify({ event: "mark", stream_sid: streamId, mark: { name } }));
  }

  async function begin(message: Message): Promise<void> {
    phase = "busy";
    streamId = String(message.stream_sid ?? "");
    const asked = Number(message.start?.media_format?.sample_rate);
    rate = RATES.has(asked) ? asked : 8000;
    const phone = callerNumber(String(message.start?.from ?? ""));
    if (!phone || !deps.allowed(phone)) {
      logEvent("warn", "call.caller.refused", { readable: !!phone });
      return hangUp();
    }
    limit = setTimeout(hangUp, MAX_CALL_MS);
    limit.unref();
    try {
      call = await deps.open(phone);
    } catch (error) {
      logEvent("error", "call.open.failed", { error: error instanceof Error ? error.message : "unknown" });
      return hangUp();
    }
    if (!over()) await say(call.opening, false);
  }

  async function answer(utterance: Buffer | null): Promise<void> {
    phase = "busy";
    try {
      const heard = utterance
        ? await call!.hear(new Blob([new Uint8Array(toWav(utterance, rate))], { type: "audio/wav" }))
        : null;
      if (over()) return;
      const result = await call!.turn(heard);
      if (!over()) await say(result.say, result.end);
    } catch (error) {
      logEvent("error", "call.stream.failed", { error: error instanceof Error ? error.message : "unknown" });
      if (!over()) listen();
    }
  }

  return {
    /** Whether the caller's details have arrived. */
    started: () => phase !== "waiting",
    closed: finish,
    async receive(raw: string): Promise<void> {
      const message = parse(raw);
      if (!message || over()) return;
      if (message.event === "start" && phase === "waiting") return begin(message);
      if (message.event === "stop") return finish();
      if (message.event === "mark" && message.mark?.name === awaiting?.name) return spoken();
      if (message.event !== "media" || phase !== "listening" || typeof message.media?.payload !== "string") return;
      const result = feed(listening, Buffer.from(message.media.payload, "base64"));
      listening = result.state;
      if (result.utterance !== undefined) await answer(result.utterance);
    },
  };
}
