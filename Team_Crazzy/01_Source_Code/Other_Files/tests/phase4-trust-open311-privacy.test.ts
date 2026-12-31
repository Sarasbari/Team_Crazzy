import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMediaAuthenticity, phashHammingDistance } from "@/lib/engines/media-authenticity";
import { computeAppealCutoffUtc, isWithinAppealWindow } from "@/lib/engines/appeals";
import { toPublicOpen311Request } from "@/lib/open311";

test("Task 7: missing EXIF never rejects, retry vs cross-case reuse distinguished, reviewer controls RETAKE_LIVE", () => {
  // Missing metadata alone -> PASS (fair to citizens).
  const missingExif = evaluateMediaAuthenticity({
    grievanceId: "GRV-00801",
    sha256: "a".repeat(64),
    phash: 0b1010n,
    exifStatus: "MISSING",
    c2paStatus: "MISSING",
  });
  assert.equal(missingExif.state, "PASS");

  // Retrying identical upload on the SAME case -> PASS.
  const retrySameCase = evaluateMediaAuthenticity({
    grievanceId: "GRV-00801",
    sha256: "a".repeat(64),
    phash: 0b1010n,
    exifStatus: "PRESENT",
    c2paStatus: "MISSING",
    existingMatches: [{ grievance_id: "GRV-00801", sha256: "a".repeat(64), phash: 0b1010n }],
  });
  assert.equal(retrySameCase.state, "PASS");
  assert.equal(retrySameCase.exact_cross_case_reuse, false);

  // Reusing photo across a DIFFERENT case -> REVIEW_HUMAN (never exposes case ID).
  const crossCase = evaluateMediaAuthenticity({
    grievanceId: "GRV-00802",
    sha256: "a".repeat(64),
    phash: 0b1010n,
    exifStatus: "PRESENT",
    c2paStatus: "MISSING",
    existingMatches: [{ grievance_id: "GRV-00801", sha256: "a".repeat(64), phash: 0b1010n }],
  });
  assert.equal(crossCase.state, "REVIEW_HUMAN");
  assert.equal(crossCase.exact_cross_case_reuse, true);
  assert.ok(!crossCase.reasons.join(" ").includes("GRV-00801"));

  // Near-match perceptual hash -> REVIEW_HUMAN.
  assert.equal(phashHammingDistance(0b1111n, 0b1010n), 2);
  const near = evaluateMediaAuthenticity({
    grievanceId: "GRV-00802",
    sha256: "b".repeat(64),
    phash: 0b1010n,
    exifStatus: "PRESENT",
    c2paStatus: "MISSING",
    existingMatches: [{ grievance_id: "GRV-00801", sha256: "c".repeat(64), phash: 0b1111n }],
  });
  assert.equal(near.near_cross_case_match, true);
  assert.equal(near.state, "REVIEW_HUMAN");

  // Automated synthetic score -> REVIEW_HUMAN, only reviewer requests RETAKE_LIVE.
  const aiFlag = evaluateMediaAuthenticity({
    grievanceId: "GRV-00803",
    sha256: "d".repeat(64),
    phash: null,
    exifStatus: "MISSING",
    c2paStatus: "INVALID",
    visionSyntheticRisk: 0.92,
  });
  assert.equal(aiFlag.state, "REVIEW_HUMAN");

  const retake = evaluateMediaAuthenticity({
    grievanceId: "GRV-00803",
    sha256: "d".repeat(64),
    phash: null,
    exifStatus: "MISSING",
    c2paStatus: "INVALID",
    reviewerRequestedRetake: true,
    reviewerReason: "Please capture the spot directly from your camera.",
  });
  assert.equal(retake.state, "RETAKE_LIVE");
});

test("Task 8: 30-day Asia/Kolkata appeal window excludes exact cutoff instant and Open311 masks private fields", () => {
  const decision = new Date("2026-11-01T18:29:00.000Z"); // 23:59 IST Nov 1
  const cutoff = computeAppealCutoffUtc(decision);
  assert.equal(isWithinAppealWindow({ finalDecisionAt: decision, now: new Date(cutoff.getTime() - 1) }).allowed, true);
  assert.equal(isWithinAppealWindow({ finalDecisionAt: decision, now: cutoff }).allowed, false);
  assert.equal(isWithinAppealWindow({ finalDecisionAt: decision, now: new Date(cutoff.getTime() + 1) }).allowed, false);

  const publicRow = toPublicOpen311Request({
    public_request_id: "33333333-3333-4333-8333-333333333333",
    category_id: "C003",
    category: "Water Leakage",
    status: "In Progress",
    normalized_taluka: "Nanded",
    normalized_locality: "Vazirabad",
    submission_date: "2026-12-01",
    updated_at: "2026-12-02T10:00:00.000Z",
  });
  assert.equal(publicRow.service_request_id, "33333333-3333-4333-8333-333333333333");
  assert.equal(publicRow.status, "open");
  assert.ok(!("complaint_text" in publicRow));
  assert.ok(!("grievance_id" in publicRow));
  assert.ok(!("latitude" in publicRow));
});
