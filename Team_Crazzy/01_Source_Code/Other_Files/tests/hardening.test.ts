import test from "node:test";
import assert from "node:assert/strict";
import { audioDuration, speechUpload } from "../../Backend/lib/ai/audio";
import { isDispatchDue } from "../../Backend/lib/webhooks/outbox";
import { runPreLlmSafetyScreen } from "../../Backend/lib/ai/safety";
import { readCsvRecords } from "../scripts/lib/csv";
import { computeLocalityScoreG } from "../../Backend/lib/engines/duplicates";
import { geminiCall2OutputSchema } from "../../Backend/lib/schemas/grievance";

test("each protected history template is covered before AI", () => {
  const history = readCsvRecords<Record<string, string>>("Database/data/mock_grievance_history.csv");
  const hits = history.filter(
    (r) => runPreLlmSafetyScreen(r.complaint_text!).pre_screen_sensitive
  );
  assert.equal(hits.filter((r) => r.sensitive === "True").length, 127);
  assert.equal(hits.filter((r) => r.sensitive === "False").length, 0);
});
test("conflicting talukas override alias equality and strict schema rejects instructions", () => {
  assert.equal(
    computeLocalityScoreG({
      targetTaluka: "Biloli",
      candidateTaluka: "Nanded",
      targetLocality: "Wazirabad",
      candidateLocality: "Vazirabad",
    }),
    0
  );
  assert.equal(
    geminiCall2OutputSchema.safeParse({
      citizen_ack: "saved",
      officer_rationale: "policy",
      close: true,
    }).success,
    false
  );
});
test("media duration comes from audio, not request fields", async () => {
  for (const seconds of [1, 30, 31]) {
    const bytes = Buffer.alloc(44 + seconds * 16000);
    bytes.write("RIFF");
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write("WAVEfmt ", 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(8000, 24);
    bytes.writeUInt32LE(16000, 28);
    bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write("data", 36);
    bytes.writeUInt32LE(bytes.length - 44, 40);
    assert.equal(await audioDuration(new Blob([bytes])), seconds);
  }
  await assert.rejects(audioDuration(new Blob(["invalid"])));
});

test("speech uploads strip recorder codec parameters without changing bytes", async () => {
  for (const type of ["audio/webm;codecs=opus", "audio/ogg; codecs=opus", "audio/mp4"]) {
    const input = new Blob([Uint8Array.of(0, 255, 7)], { type });
    const upload = speechUpload(input);
    assert.equal(upload.type, type.split(";")[0]);
    assert.deepEqual(await upload.arrayBuffer(), await input.arrayBuffer());
  }
});

test("initial outbox delivery tolerates DB clock skew without bypassing leases or retries", () => {
  const now = Date.parse("2026-12-16T19:45:15Z");
  const created = new Date(now + 4000).toISOString();
  const fresh = { status: "PENDING", attempts: 0, created_at: created, next_retry_at: created } as const;
  assert.equal(isDispatchDue(fresh, now), true);
  assert.equal(isDispatchDue({ ...fresh, next_retry_at: new Date(now + 60000).toISOString() }, now), false);
  assert.equal(isDispatchDue({ ...fresh, status: "RETRYING", attempts: 1 }, now), false);
  assert.equal(isDispatchDue({ ...fresh, status: "RETRYING", attempts: 1 }, now + 4000), true);
  assert.equal(isDispatchDue({ ...fresh, status: "DELIVERED" }, now + 5000), false);
});

import { suggestPlace } from "../../Backend/lib/constants/nanded";
test("spoken place aliases require an unambiguous match", () => {
  assert.deepEqual(suggestPlace("वजीराबाद मध्ये पाणी"), {
    locality: "Vazirabad",
    taluka: "Nanded",
  });
  assert.deepEqual(suggestPlace("कुंटूर गावात"), { locality: "Kuntur", taluka: "Biloli" });
  assert.equal(suggestPlace("Wazirabad or Kuntur"), null);
  assert.equal(suggestPlace("Waiting for water"), null);
});
