/** Speaks one line with Sarvam, in the 8 kHz quality a phone line carries, and handles WAV. */
import { metered } from "../observability/provider-usage";
import type { Line } from "./voice-call";
import type { Env, Fetcher } from "./whatsapp";

const TIMEOUT_MS = 10_000;
/** The model's limit for one request. */
const MAX_CHARACTERS = 2_500;

/** A WAV file of 16-bit mono audio. */
export function toWav(pcm: Buffer, rate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** The bare audio inside a WAV file, which is what a phone line plays. */
export function fromWav(wav: Buffer): Buffer {
  for (let at = 12; at + 8 <= wav.length; at += 8 + wav.readUInt32LE(at + 4)) {
    if (wav.toString("ascii", at, at + 4) === "data") return wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4));
  }
  throw new Error("Not a WAV file");
}

/** A WAV file holding the spoken line. */
export async function speak(
  { text, lang }: Line, env: Env, fetcher: Fetcher = fetch, rate = 8000,
): Promise<Buffer> {
  const key = env.SARVAM_API_KEY?.trim();
  if (!key) throw new Error("SARVAM_API_KEY is not set");
  const response = await metered("speech", 1, () => fetcher("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      text: text.slice(0, MAX_CHARACTERS),
      target_language_code: `${lang}-IN`,
      model: "bulbul:v3",
      speech_sample_rate: rate,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }));
  if (!response.ok) throw new Error(`Speech HTTP ${response.status}`);
  const { audios } = (await response.json()) as { audios?: string[] };
  if (!audios?.[0]) throw new Error("Speech returned no audio");
  return Buffer.from(audios[0], "base64");
}
