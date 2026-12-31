import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { completionBlockers, farFromSpot, frameSize, takenTime } from "@/lib/engines/capture";
import { photoFacts } from "@/lib/evidence/photo";

const NOW = Date.parse("2026-12-30T10:00:00Z");

test("the photo's own time wins over the app's", () => {
  assert.equal(takenTime("2026-12-29T08:00:00.000Z", true, "2026-12-30T09:59:00.000Z", NOW), "2026-12-29T08:00:00.000Z");
});

test("a live shot without its own time takes the shutter time, a chosen file does not", () => {
  assert.equal(takenTime(undefined, true, "2026-12-30T09:59:00.000Z", NOW), "2026-12-30T09:59:00.000Z");
  assert.equal(takenTime(undefined, false, "2026-12-30T09:59:00.000Z", NOW), undefined);
  assert.equal(takenTime(undefined, undefined, "2026-12-30T09:59:00.000Z", NOW), undefined);
  // A draft saved offline and sent later keeps its time.
  assert.equal(takenTime(undefined, true, "2026-12-28T09:00:00.000Z", NOW), "2026-12-28T09:00:00.000Z");
});

test("a shutter time ahead of the server, or unreadable, is not believed", () => {
  assert.equal(takenTime(undefined, true, "2026-12-30T10:04:00.000Z", NOW), "2026-12-30T10:04:00.000Z");
  assert.equal(takenTime(undefined, true, "2026-12-30T10:06:00.000Z", NOW), undefined);
  assert.equal(takenTime(undefined, true, "not a time", NOW), undefined);
  assert.equal(takenTime(undefined, true, undefined, NOW), undefined);
});

test("far from the complaint spot follows the database's rule", () => {
  assert.equal(farFromSpot(250), false);
  assert.equal(farFromSpot(251), true);
  assert.equal(farFromSpot(300, 60), false);
  assert.equal(farFromSpot(451, 5000), true);
});

test("a camera frame is shrunk to the longest side, never enlarged", () => {
  assert.deepEqual(frameSize(4000, 3000, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(frameSize(720, 1280, 1600), { width: 720, height: 1280 });
});

test("a live camera upload records the shutter time and the phone's location", async () => {
  const frame = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#777" } }).jpeg().toBuffer();
  const device = { latitude: 19.15, longitude: 77.3, accuracy: 12 };
  const at = new Date(Date.now() - 60_000).toISOString();
  const live = await photoFacts(frame, frame, device, { at, live: true });
  assert.equal(live.taken, at);
  assert.equal("locationSource" in live && live.locationSource, "device");
  const chosen = await photoFacts(frame, frame, device, { at });
  assert.equal(chosen.taken, undefined);
});

const after = (...codes: string[]) => ({ kind: "after", checked: true, findings: codes.map((code) => ({ code })) });

test("an after photo without time or place cannot be waved through", () => {
  // The edited-photo case: a gallery file carries no capture time.
  assert.deepEqual(completionBlockers([after("NO_COPY_FOUND", "TIME_MISSING")]), ["TIME_MISSING"]);
  assert.deepEqual(completionBlockers([after("LOCATION_MISSING"), after("LOCATION_FAR")]), ["LOCATION_MISSING", "LOCATION_FAR"]);
  assert.deepEqual(completionBlockers([after("SAME_AS_CITIZEN_PHOTO", "TAKEN_BEFORE_COMPLAINT")]),
    ["SAME_AS_CITIZEN_PHOTO", "TAKEN_BEFORE_COMPLAINT"]);
  assert.deepEqual(completionBlockers([{ kind: "after", checked: false, findings: [] }]), ["NOT_CHECKED"]);
});

test("doubts a person can judge, and the before photo, do not block", () => {
  assert.deepEqual(completionBlockers([after("NO_COPY_FOUND", "LOCATION_MATCH", "TIME_AFTER_COMPLAINT")]), []);
  assert.deepEqual(completionBlockers([after("UNCLEAR_IMAGE", "NO_COMPLAINT_PIN", "SIMILAR_OTHER_CASE")]), []);
  assert.deepEqual(completionBlockers([{ kind: "before", checked: true, findings: [{ code: "TIME_MISSING" }] }]), []);
  assert.deepEqual(completionBlockers([]), []);
});
