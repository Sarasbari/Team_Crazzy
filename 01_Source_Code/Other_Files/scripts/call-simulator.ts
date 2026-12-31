/**
 * Talk to the voice agent from this laptop before any phone line exists. A local
 * page records each answer, and the same code a real call will use replies.
 * Reports filed here are real. Listens on 127.0.0.1 only; never tunnel this port.
 *
 *   npm run call:sim            (calls as the first allow-listed number)
 *   npm run call:sim -- 98xxxxxxxx
 */
import { createServer } from "node:http";
import { callerNumber, openCall } from "../../Backend/lib/bot/call";
import { callPage } from "../../Backend/lib/bot/call-page";
import { portalAnalysis, portalTranscription, type BotDeps } from "../../Backend/lib/bot/services";
import { speak } from "../../Backend/lib/bot/speech";
import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";
import { isAllowed } from "../../Backend/lib/services/citizen-delivery";

const PORT = 3301;
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

// Reports reach the officer queue, as under `npm run dev:live`.
process.env.RESOLUTION_ENABLED = "true";
const env = process.env;

function main(): void {
  const phone = callerNumber(process.argv[2] ?? env.NOTIFY_ALLOWLIST_PHONES?.split(",")[0] ?? "");
  if (!phone || !isAllowed("WHATSAPP", phone, env)) {
    throw new Error("Give a phone number that is listed in NOTIFY_ALLOWLIST_PHONES.");
  }
  const db = getSupabaseAdmin();
  const deps: BotDeps = { db, env, analyze: portalAnalysis(db), transcribe: portalTranscription };
  const page = callPage({
    base: "",
    phone,
    open: (number) => openCall(deps, number),
    allowed: () => true,
    speak: (line) => speak(line, env, fetch, 16_000),
  });
  createServer((request, response) => {
    // Another website open in the browser must not be able to drive a call.
    if (!HOSTS.has(request.headers.host ?? "")) return void response.writeHead(403).end();
    if (!page(request, response)) response.writeHead(404).end();
  }).listen(PORT, "127.0.0.1", () => {
    process.stdout.write(`Call test page: http://127.0.0.1:${PORT}\n`);
  });
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : "Failed") + "\n");
  process.exitCode = 1;
}
