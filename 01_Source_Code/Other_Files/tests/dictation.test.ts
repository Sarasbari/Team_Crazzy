import test from "node:test";
import assert from "node:assert/strict";
import { reviewDictation } from "@/lib/ai/dictation";

test("60 synthetic dictation samples preserve numbers, locations and negation", () => {
  for (let n = 1; n <= 15; n++) {
    for (const [spoken, expected] of [
      [
        "Uh, actually, there is a water leakage, um, sorry, not water leakage, the drain is broken near Chowk " +
          n +
          ".",
        "The drain is broken near Chowk " + n + ".",
      ],
      [
        "गेटजवळ, नाही, गेटच्या मागे " + n + " दिवसांपासून कचरा आहे.",
        "गेटच्या मागे " + n + " दिवसांपासून कचरा आहे.",
      ],
      ["पानी नहीं आ रहा है, उम, " + n + " दिन से।", "पानी नहीं आ रहा है, " + n + " दिन से।"],
      ["Um, ward " + n + " में road ठीक नहीं है।", "Ward " + n + " में road ठीक नहीं है।"],
    ] as const) {
      const result = reviewDictation(spoken);
      assert.equal(result.draft, expected);
      assert.equal(result.needs_confirmation, false);
    }
  }
});
test("ambiguous correction, protected speech, quotes and intentional words survive", () => {
  for (const s of [
    "Cancel my ration card request",
    "The worker said “um, no”",
    "I said okay to the contractor.",
    "Ward 7, sorry, cancel that near the bridge.",
  ]) {
    assert.equal(reviewDictation(s).draft, s);
  }
  assert.equal(
    reviewDictation("Ward 7, sorry, cancel that near the bridge.").needs_confirmation,
    true,
  );
  const risk = reviewDictation("Uh, child abuse, sorry, not child abuse, broken road.");
  assert.equal(risk.protected, true);
  assert.equal(risk.needs_confirmation, true);
});
