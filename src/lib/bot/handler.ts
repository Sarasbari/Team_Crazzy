/** One inbound WhatsApp message: load the chat, take one step, save, reply. */
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { logEvent } from "@/lib/observability/logger";
import { scheduleLangfuseFlush } from "@/lib/telemetry/langfuse";
import { step, type Reply } from "./conversation";
import { citizenByPhone, citizenServices, loadSession, portalAnalysis, portalTranscription, saveSession, type BotDeps } from "./services";
import type { Env, Inbound } from "./whatsapp";

export type Send = (reply: Reply) => Promise<void>;

/** Messages from one number are handled in the order they arrived. */
const queues = new Map<string, Promise<void>>();
const accounts = new Map<string, string>();

async function handle(message: Inbound, deps: BotDeps, send: Send): Promise<void> {
  const { db, env } = deps;
  if (!/^91[6-9]\d{9}$/.test(message.from)) {
    await send({ text: "Nivaran serves Nanded district and accepts Indian mobile numbers only." });
    return;
  }
  const actor = accounts.get(message.from) ?? await citizenByPhone(db, message.from);
  accounts.set(message.from, actor);
  const session = await loadSession(db, env, message.from);
  const input = { type: message.type, text: message.text, button: message.button, audio: message.audio, photo: message.photo, message: message.id };
  const result = await step(session, input, citizenServices(deps, actor, message.from));
  await saveSession(db, env, message.from, { ...result.session, seenAt: new Date().toISOString() });
  for (const reply of result.replies) await send(reply);
}

/** Runs work after whatever is already under way for the same phone. */
export function onPhoneQueue(phone: string, work: () => Promise<void>): Promise<void> {
  const queued = (queues.get(phone) ?? Promise.resolve()).catch(() => undefined).then(work);
  queues.set(phone, queued);
  return queued;
}

export function handleMessage(message: Inbound, env: Env, send: Send, overrides: Partial<BotDeps> = {}): Promise<void> {
  const work = async () => {
    try {
      if ((env.BOT_RECEIPT_KEY ?? "").length < 32) throw new Error("BOT_RECEIPT_KEY is not set");
      const db = overrides.db ?? getSupabaseAdmin();
      scheduleLangfuseFlush();
      await handle(message, {
        db, env,
        analyze: overrides.analyze ?? portalAnalysis(db),
        transcribe: overrides.transcribe ?? portalTranscription,
        fetcher: overrides.fetcher,
      }, send);
    } catch (error) {
      // Database errors are plain objects with a code.
      const detail = error as { code?: unknown; message?: unknown };
      logEvent("error", "whatsapp.chat.failed", { code: detail?.code, error: String(detail?.message ?? "unknown") });
      await send({ text: "Something went wrong. Please send that again.\nकुछ गड़बड़ हुई, फिर भेजें।\nकाहीतरी चुकले, पुन्हा पाठवा." })
        .catch(() => undefined);
    }
  };
  return onPhoneQueue(message.from, work);
}
