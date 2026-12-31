import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";

/** @param {Record<string, string | undefined>} env */
export function providerPatch(env) {
  const google = [env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET];
  const sms = [env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, env.TWILIO_VERIFY_SERVICE_SID];
  /** @type {Record<string, string | boolean | number>} */
  const patch = {};
  if (google.some(Boolean)) {
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(google[0] || "") ||
        !/^\S{12,}$/.test(google[1] || "")) throw Error("Check both Google web client fields.");
    Object.assign(patch, {
      external_google_enabled: true, external_google_client_id: google[0],
      external_google_secret: google[1], external_google_skip_nonce_check: false,
      security_manual_linking_enabled: true,
    });
  }
  if (sms.some(Boolean)) {
    if (!/^AC[0-9a-f]{32}$/i.test(sms[0] || "") || !/^[0-9a-f]{32}$/i.test(sms[1] || "") ||
        !/^VA[0-9a-f]{32}$/i.test(sms[2] || "")) throw Error("Check all three Twilio Verify fields.");
    Object.assign(patch, {
      external_phone_enabled: true, sms_autoconfirm: false, sms_provider: "twilio_verify",
      sms_twilio_verify_account_sid: sms[0], sms_twilio_verify_auth_token: sms[1],
      sms_twilio_verify_message_service_sid: sms[2], sms_otp_length: 6,
    });
  }
  return patch;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== "--apply")) throw Error("Use npm run auth:check or npm run auth:apply.");
  const read = file => existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const app = read(".env.local");
  const env = read(".env.auth.local");
  const patch = providerPatch(env);
  const url = app.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const project = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(url || "")?.[1];
  if (!project || !app.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw Error("Check .env.local Supabase URL and anon key.");
  console.log("Project", project, "\nGoogle redirect URI", url + "/auth/v1/callback");
  console.log("Supabase redirect URL", "http://127.0.0.1:3200/citizen/callback");
  console.log("Configured locally", { google: !!patch.external_google_enabled, phone: !!patch.external_phone_enabled });
  const options = () => ({ redirect: "error", signal: AbortSignal.timeout(15000) });
  if (args[0] === "--apply") {
    if (!Object.keys(patch).length || !env.SUPABASE_ACCESS_TOKEN?.startsWith("sbp_"))
      throw Error("Provide one complete provider and a Supabase personal access token in .env.auth.local.");
    const response = await fetch("https://api.supabase.com/v1/projects/" + project + "/config/auth", {
      ...options(), method: "PATCH", body: JSON.stringify(patch),
      headers: { Authorization: "Bearer " + env.SUPABASE_ACCESS_TOKEN, "Content-Type": "application/json" },
    });
    if (!response.ok) throw Error("Supabase rejected the configuration (HTTP " + response.status + "). Check provider credentials and project permissions.");
    console.log("Supabase accepted the selected settings.");
  }
  const live = await fetch(url + "/auth/v1/settings", { ...options(), headers: { apikey: app.NEXT_PUBLIC_SUPABASE_ANON_KEY } });
  if (!live.ok) throw Error("Could not check live provider settings.");
  const { external } = await live.json();
  console.log("Enabled on Supabase", { google: external.google, phone: external.phone });
  if (args.length && ((patch.external_google_enabled && !external.google) || (patch.external_phone_enabled && !external.phone)))
    throw Error("Activation not yet confirmed. Run npm run auth:check again.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.constructor === Error ? error.message : "Configuration check failed. Check network and file access.");
    process.exitCode = 1;
  });
}
