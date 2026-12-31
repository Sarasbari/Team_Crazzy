import test from "node:test";
import assert from "node:assert/strict";
import { providerPatch } from "../scripts/m1-auth.mjs";

test("M1 setup ignores blank providers and rejects partially filled groups", () => {
  assert.deepEqual(providerPatch({}), {});
  assert.throws(() => providerPatch({ GOOGLE_OAUTH_CLIENT_ID: "x.apps.googleusercontent.com" }));
  assert.throws(() => providerPatch({ TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32) }));
  const google = providerPatch({
    GOOGLE_OAUTH_CLIENT_ID: "example.apps.googleusercontent.com",
    GOOGLE_OAUTH_CLIENT_SECRET: "example-for-tests-only",
  });
  assert.equal(google.external_google_enabled, true);
  assert.equal(google.external_google_skip_nonce_check, false);
  assert.equal(google.security_manual_linking_enabled, true);
  assert.ok(!("sms_provider" in google));
  const phone = providerPatch({
    TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
    TWILIO_AUTH_TOKEN: "b".repeat(32),
    TWILIO_VERIFY_SERVICE_SID: "VA" + "c".repeat(32),
  });
  assert.equal(phone.sms_autoconfirm, false);
  assert.equal(phone.sms_provider, "twilio_verify");
  assert.ok(!("external_google_enabled" in phone));
});
