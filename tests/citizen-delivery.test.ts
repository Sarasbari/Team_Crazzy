import test from "node:test";
import assert from "node:assert/strict";
import { isAllowed, isConfigured } from "../src/lib/services/citizen-delivery";

test("only allowlisted addresses are ever messaged", () => {
  const env = { NOTIFY_ALLOWLIST_EMAILS: "Me@Example.test", NOTIFY_ALLOWLIST_PHONES: "+91 98765-43210" };
  assert.equal(isAllowed("EMAIL", "me@example.test", env), true);
  assert.equal(isAllowed("EMAIL", "other@example.test", env), false);
  assert.equal(isAllowed("WHATSAPP", "919876543210", env), true);
  assert.equal(isAllowed("WHATSAPP", "919876543211", env), false);
  assert.equal(isAllowed("EMAIL", "me@example.test", {}), false);
});

test("placeholder WhatsApp settings do not count as configured", () => {
  assert.equal(isConfigured("WHATSAPP", { WHATSAPP_PHONE_NUMBER_ID: "...", WHATSAPP_TOKEN: "..." }), false);
  assert.equal(isConfigured("EMAIL", { SMTP_USER: "a@example.test", SMTP_APP_PASSWORD: "x".repeat(16) }), true);
});
