import assert from "node:assert/strict";
import { test } from "node:test";

import { feed, startListening } from "@/lib/bot/listening";
import { frames, noise, silence, speech } from "./voice-audio";

/** Plays frames until the listener settles; reports when it did, in milliseconds. */
function listen(...pieces: Buffer[]) {
  let state = startListening(8000);
  for (const [i, frame] of frames(...pieces).entries()) {
    const result = feed(state, frame);
    state = result.state;
    if (result.utterance !== undefined) return { utterance: result.utterance, at: (i + 1) * 20 };
  }
  return { utterance: undefined, at: 0 };
}
const ms = (audio: Buffer) => audio.length / 16;

test("an answer ends a second after the caller stops", () => {
  const { utterance, at } = listen(silence(1000), speech(800), silence(3000));
  assert.ok(utterance);
  assert.equal(at, 2800);
  // The answer keeps a little before the first sound, so no syllable is clipped.
  assert.ok(ms(utterance) >= 2000 && ms(utterance) <= 2200, String(ms(utterance)));
});

test("a short word is enough", () => {
  assert.ok(listen(silence(500), speech(240), silence(2000)).utterance);
});

test("a pause inside a sentence does not end it", () => {
  const { at } = listen(speech(600), silence(600), speech(600), silence(2000));
  assert.equal(at, 2800);
});

test("saying nothing is reported after eight seconds", () => {
  const { utterance, at } = listen(silence(9000));
  assert.equal(utterance, null);
  assert.equal(at, 8000);
});

test("a click or a steady hum is not speech", () => {
  assert.equal(listen(silence(500), speech(60), silence(9000)).utterance, null);
  assert.equal(listen(noise(9000)).utterance, null);
});

test("speech is still found over a steady hum", () => {
  assert.ok(listen(noise(1000), speech(500), noise(2000)).utterance);
});

test("a caller who never pauses is cut off", () => {
  const { utterance, at } = listen(speech(30_000));
  assert.ok(utterance);
  assert.ok(at <= 25_500, String(at));
});
