/**
 * The voice server: the web call page and the phone-line socket. Run it beside
 * `npm run dev:live`, and point the tunnel at this port, never at the web app's.
 * Reports filed by voice are real.
 *
 *   npm run voice
 */
import { openCall } from "../../Backend/lib/bot/call";
import { callPage, pageKey } from "../../Backend/lib/bot/call-page";
import { portalAnalysis, portalTranscription, type BotDeps } from "../../Backend/lib/bot/services";
import { speak } from "../../Backend/lib/bot/speech";
import { createVoiceServer, voiceSecret } from "../../Backend/lib/bot/voice-server";
import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";
import { isAllowed } from "../../Backend/lib/services/citizen-delivery";

const PORT = 3300;
const APP_PORT = 3200;

// Reports reach the officer queue, as under `npm run dev:live`.
process.env.RESOLUTION_ENABLED = "true";
const env = process.env;

function main(): void {
  const secret = voiceSecret(env);
  const db = getSupabaseAdmin();
  const deps: BotDeps = { db, env, analyze: portalAnalysis(db), transcribe: portalTranscription };
  const open = (phone: string) => openCall(deps, phone);
  const allowed = (phone: string) => isAllowed("WHATSAPP", phone, env);
  createVoiceServer({
    secret,
    upstreamPort: APP_PORT,
    stream: { open, allowed, speak: (line, rate) => speak(line, env, fetch, rate) },
    // A phone's speaker does better than a phone line, so the page gets 16 kHz.
    page: callPage({ base: "/call", key: pageKey(env), open, allowed, speak: (line) => speak(line, env, fetch, 16_000) }),
  }).listen(PORT, "127.0.0.1", () => {
    process.stdout.write(`Voice server on http://127.0.0.1:${PORT}, passing WhatsApp to port ${APP_PORT}\n`);
  });
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : "Failed") + "\n");
  process.exitCode = 1;
}
