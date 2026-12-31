/**
 * Decides when a caller has finished an answer, from 16-bit mono audio alone.
 * Time is counted in audio received, so a slow network changes nothing.
 */
const MIN_SPEECH_MS = 120;
const END_QUIET_MS = 1_000;
const NO_INPUT_MS = 8_000;
const MAX_SPEECH_MS = 25_000;
/** Kept from before the first sound, so no syllable is clipped. */
const PRE_ROLL_MS = 300;
/** Loudness above which sound counts as speech: three times the line noise, within these. */
const MIN_LEVEL = 350;
const MAX_LEVEL = 2_000;

export interface Listening {
  readonly rate: number;
  /** The quietest the line has recently been. */
  readonly floor: number;
  readonly totalMs: number;
  readonly loudMs: number;
  readonly quietMs: number;
  /** Zero until speech has begun. */
  readonly speechMs: number;
  readonly chunks: readonly Buffer[];
}

export const startListening = (rate: number): Listening =>
  ({ rate, floor: Infinity, totalMs: 0, loudMs: 0, quietMs: 0, speechMs: 0, chunks: [] });

function level(pcm: Buffer): number {
  const samples = Math.floor(pcm.length / 2);
  let sum = 0;
  for (let i = 0; i < samples; i++) sum += pcm.readInt16LE(i * 2) ** 2;
  return samples ? Math.sqrt(sum / samples) : 0;
}

/**
 * Takes the next piece of audio. `utterance` is the answer once it has ended,
 * null when nothing was said, and absent while still listening.
 */
export function feed(state: Listening, pcm: Buffer): { state: Listening; utterance?: Buffer | null } {
  const ms = (audio: Buffer) => (audio.length / 2 / state.rate) * 1_000;
  const duration = ms(pcm);
  const loudness = level(pcm);
  const floor = Math.min(state.floor * 1.002, loudness);
  const loud = loudness > Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, floor * 3));
  const totalMs = state.totalMs + duration;
  const chunks = [...state.chunks, pcm];

  if (state.speechMs) {
    const quietMs = loud ? 0 : state.quietMs + duration;
    const speechMs = state.speechMs + duration;
    const next = { ...state, floor, totalMs, quietMs, speechMs, chunks };
    return quietMs >= END_QUIET_MS || speechMs >= MAX_SPEECH_MS
      ? { state: next, utterance: Buffer.concat(chunks) }
      : { state: next };
  }

  const loudMs = loud ? state.loudMs + duration : 0;
  if (loudMs >= MIN_SPEECH_MS) return { state: { ...state, floor, totalMs, loudMs, speechMs: loudMs, chunks } };
  let kept = chunks.reduce((sum, chunk) => sum + ms(chunk), 0);
  let from = 0;
  while (kept > PRE_ROLL_MS + loudMs) kept -= ms(chunks[from++]!);
  const next = { ...state, floor, totalMs, loudMs, chunks: chunks.slice(from) };
  return totalMs >= NO_INPUT_MS && !loudMs ? { state: next, utterance: null } : { state: next };
}
