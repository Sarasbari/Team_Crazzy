import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { citizenCopy } from "@/lib/evidence/compare";
import { exifTime, fingerprintPhoto, hashDistance, photoFacts, readPhotoOrigin } from "@/lib/evidence/photo";

/** A repeatable scene of coloured blocks, different for each seed. */
export async function scene(seed: number): Promise<Buffer> {
  let state = seed;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const blocks = Array.from({ length: 40 }, () => {
    const shade = Math.floor(next() * 255);
    return `<rect x="${next() * 560}" y="${next() * 400}" width="${60 + next() * 180}" height="${40 + next() * 160}" fill="rgb(${shade},${shade},${shade})"/>`;
  }).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#777"/>${blocks}</svg>`))
    .jpeg({ quality: 90 })
    .toBuffer();
}

test("the same picture saved again matches, a different one does not", async () => {
  const original = await scene(7);
  const resaved = await sharp(original).resize(500).jpeg({ quality: 60 }).toBuffer();
  const a = await fingerprintPhoto(original);
  assert.ok(hashDistance(a.fingerprint!, (await fingerprintPhoto(resaved)).fingerprint!) <= 6);
  assert.ok(hashDistance(a.fingerprint!, (await fingerprintPhoto(await scene(99))).fingerprint!) > 8);
});

test("a cut-out is close to one of the original's windows", async () => {
  const original = await scene(7);
  const cut = await sharp(original).extract({ left: 64, top: 48, width: 512, height: 384 }).jpeg().toBuffer();
  const whole = await fingerprintPhoto(original);
  const part = (await fingerprintPhoto(cut)).fingerprint!;
  assert.ok(whole.windows.some((window) => hashDistance(window, part) <= 8));
});

test("a plain picture is unclear, not a match", async () => {
  const plain = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#888888" } }).jpeg().toBuffer();
  assert.deepEqual(await fingerprintPhoto(plain), { fingerprint: null, windows: [] });
});

test("camera time is read as India time unless the photo says otherwise", () => {
  assert.equal(exifTime("2026:12:30 10:00:00", undefined), "2026-12-30T04:30:00.000Z");
  assert.equal(exifTime("2026:12:30 10:00:00", "+00:00"), "2026-12-30T10:00:00.000Z");
  assert.equal(exifTime("not a time", undefined), undefined);
});

test("time comes from the original file, and the phone location fills a gap", async () => {
  const original = await sharp(await scene(3))
    .withExif({ IFD2: { DateTimeOriginal: "2026:12:30 10:00:00" } })
    .jpeg()
    .toBuffer();
  assert.equal((await readPhotoOrigin(original)).taken, "2026-12-30T04:30:00.000Z");
  const facts = await photoFacts(original, await scene(3), { latitude: 19.15, longitude: 77.3, accuracy: 20 });
  assert.equal("locationSource" in facts && facts.locationSource, "device");
});

test("the citizen's picture passed off as the repair is caught", async () => {
  const citizen = (await scene(5)).toString("base64");
  const after = (await sharp(await scene(5)).resize(400).jpeg().toBuffer()).toString("base64");
  const images = { complaint: null, citizen, photos: [{ id: "a", kind: "after", image: after }] };
  assert.equal((await citizenCopy(images))[0]?.code, "SAME_AS_CITIZEN_PHOTO");
});
