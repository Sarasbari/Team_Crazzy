import assert from "node:assert/strict";
import { test } from "node:test";

import { isPrivateReport, isRetryable } from "@/lib/offline/outbox";

test("only failures that could succeed later are retried", () => {
  assert.equal(isRetryable(new TypeError("Failed to fetch")), true);
  for (const status of [401, 408, 429, 500, 503]) assert.equal(isRetryable(Error(String(status))), true, String(status));
  for (const status of [403, 404, 409, 422]) assert.equal(isRetryable(Error(String(status))), false, String(status));
});

test("protected reports are kept off the device", () => {
  assert.equal(isPrivateReport("The streetlight is not working"), false);
  assert.equal(isPrivateReport("The streetlight is not working", { protect: true }), true);
  assert.equal(isPrivateReport("Something happened", { category: "C017" }), true);
  assert.equal(isPrivateReport("A man keeps stalking me, women safety problem"), true);
});
