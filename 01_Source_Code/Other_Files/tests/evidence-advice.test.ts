/** Each held case is told what is wrong with its own photos, not one fixed sentence. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { aiFindings } from "@/lib/evidence/compare";
import { photosHoldCompletion, repairAdvice, type AdviceFinding } from "@/lib/engines/evidence-advice";

const after = (...findings: AdviceFinding[]) => ({ kind: "after", checked: true, findings });
const suspicious = (code: string, extra: Partial<AdviceFinding> = {}) => ({ code, level: "suspicious", ...extra });
const said = (text: string) => ({ en: text, hi: `hi ${text}`, mr: `mr ${text}` });
const answer = {
  samePlace: "uncertain" as const,
  change: "uncertain" as const,
  subject: "job" as const,
  screen: "no" as const,
  summary: "A desk.",
  message: said("The after photo shows an office desk, not a waste collection point."),
  retake: said("Photograph the spot where waste was missed, after clearing it."),
};

test("different problems give different messages and rework notes", () => {
  const far = repairAdvice({ photos: [after(suspicious("LOCATION_FAR", { meters: 1400 }))], ai: null }, "Missed waste collection", "en");
  assert.match(far.problems[0]!, /after photo was taken 1\.4 km from the complaint spot/);
  assert.match(far.retake[0]!, /Missed waste collection/);
  const citizen = repairAdvice({ photos: [after(suspicious("SAME_AS_CITIZEN_PHOTO"))], ai: null }, "Pothole", "en");
  assert.match(citizen.problems[0]!, /citizen's own photo/);
  assert.notEqual(far.retake[0], citizen.retake[0]);
});

test("the AI's case-specific sentence replaces the general AI lines, in the reader's language", () => {
  const ai = { findings: aiFindings({ ...answer, subject: "unrelated" }) };
  const advice = repairAdvice({ photos: [after()], ai }, "Missed waste collection", "mr");
  assert.deepEqual(advice.problems, [`mr ${answer.message.en}`]);
  assert.deepEqual(advice.retake, [`mr ${answer.retake.en}`]);
});

test("a screen suspicion is always worded as a suspicion, whatever the AI wrote", () => {
  const ai = { findings: aiFindings({ ...answer, screen: "yes", message: said("The after photo shows a screen.") }) };
  const advice = repairAdvice({ photos: [after()], ai }, "Pothole", "en");
  assert.equal(advice.problems.length, 2);
  assert.match(advice.problems[1]!, /looks like it may be of a screen.*Please check it/);
  assert.deepEqual(advice.retake, [answer.retake.en]);
});

test("without the AI's sentence the message still names the job", () => {
  const advice = repairAdvice({ photos: [after()], ai: { findings: [suspicious("AI_NO_CHANGE")] } }, "Broken streetlight", "en");
  assert.match(advice.problems[0]!, /Broken streetlight/);
  assert.equal(advice.retake.length, 1);
});

test("a problem with the before photo is named but the worker is not asked to repeat it", () => {
  const before = { kind: "before", checked: true, findings: [{ code: "TIME_MISSING", level: "uncertain" }] };
  const advice = repairAdvice({ photos: [before], ai: null }, "Pothole", "en");
  assert.match(advice.problems[0]!, /before photo/);
  assert.deepEqual(advice.retake, []);
});

test("clean photos raise nothing", () => {
  const ai = { findings: aiFindings({ ...answer, samePlace: "yes", change: "resolved" }) };
  assert.deepEqual(repairAdvice({ photos: [after({ code: "LOCATION_MATCH", level: "matched" })], ai }, "Pothole", "en"), {
    problems: [],
    retake: [],
  });
});

test("an unrelated or screen photo is never also reported as a visible repair", () => {
  for (const odd of [{ subject: "unrelated" as const }, { screen: "yes" as const }]) {
    const findings = aiFindings({ ...answer, samePlace: "yes", change: "resolved", ...odd });
    assert.deepEqual(findings.map((f) => f.level), ["suspicious"]);
    assert.equal(findings[0]!.message?.en, answer.message.en);
  }
});

test("the photo message is shown only when the photos are what holds the case", () => {
  const view = { photos: [after()], doubtful: false, decision: null };
  assert.equal(photosHoldCompletion(view), false);
  assert.equal(photosHoldCompletion({ ...view, doubtful: true }), true);
  assert.equal(photosHoldCompletion({ ...view, doubtful: true, decision: { reason: "seen" } }), false);
  assert.equal(photosHoldCompletion({ ...view, decision: { reason: "seen" }, photos: [after(suspicious("LOCATION_FAR"))] }), true);
});
