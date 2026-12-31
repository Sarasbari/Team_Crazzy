import test from "node:test";
import assert from "node:assert/strict";
import { emailSubject, isAllowed, isConfigured, officerAddress, whatsappTemplate } from "../../Backend/lib/services/citizen-delivery";

test("each moment picks its own WhatsApp template and falls back to the shared one", () => {
  const env = {
    WHATSAPP_TEMPLATE_NAME: "shared",
    WHATSAPP_TEMPLATE_ESCALATED: "up",
    WHATSAPP_TEMPLATE_ACTION: "act",
    WHATSAPP_TEMPLATE_CLOSED: "done",
  };
  for (const kind of ["ESCALATED", "GRIEVANCE_ESCALATED", "GRIEVANCE_REOPENED"]) assert.equal(whatsappTemplate(kind, env), "up");
  for (const kind of ["NEEDS_INFO", "ANSWERED"]) assert.equal(whatsappTemplate(kind, env), "act");
  assert.equal(whatsappTemplate("GRIEVANCE_RESOLVED", env), "done");
  assert.equal(whatsappTemplate("SUBSCRIBED", env), "shared");
  assert.equal(whatsappTemplate("ESCALATED", { WHATSAPP_TEMPLATE_NAME: "shared" }), "shared");
  assert.equal(whatsappTemplate("ESCALATED", {}), "grievance_update");
});

test("officer alerts go only to the configured officer", () => {
  const env = { NOTIFY_OFFICER_EMAIL: " officer@example.test ", NOTIFY_OFFICER_PHONE: "98765 43210" };
  assert.equal(officerAddress("EMAIL", env), "officer@example.test");
  assert.equal(officerAddress("WHATSAPP", env), "919876543210");
  assert.equal(officerAddress("EMAIL", {}), "");
  assert.equal(officerAddress("WHATSAPP", {}), "");
});

test("the subject says who the message is for", () => {
  assert.equal(emailSubject({ report: "GRV-00001" }), "[Citizen] Update on grievance GRV-00001");
  assert.equal(emailSubject({ report: "GRV-00001", audience: "OFFICER" }), "[Officer] Grievance GRV-00001");
});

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
