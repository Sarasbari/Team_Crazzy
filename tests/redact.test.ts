import assert from "node:assert/strict";
import { test } from "node:test";

import { redactContacts } from "@/lib/privacy/redact";

test("masks phone, email and ID numbers in the forms people type them", () => {
  for (const secret of ["9876543210", "98765 43210", "+91-9876543210", "९८७६५४३२१०", "ravi@example.com", "1234 5678 9012"])
    assert.doesNotMatch(redactContacts(`Water leak, call ${secret} today`), new RegExp(secret.replace(/[+]/g, "\\+")));
});

test("leaves case numbers, dates and counts alone", () => {
  const text = "GRV-00801 filed 2026-12-30, ward 12, leaking for 3 days near pole 4521";
  assert.equal(redactContacts(text), text);
});
