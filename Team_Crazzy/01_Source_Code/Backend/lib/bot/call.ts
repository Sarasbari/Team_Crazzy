/**
 * One live call: who is calling, what they said, and what to answer. A call
 * keeps its own draft in memory, so it never disturbs the WhatsApp chat; the
 * reports it files join that chat's list, so "status" there shows them.
 */
import { logEvent } from "@/lib/observability/logger";
import { remember } from "./conversation";
import { onPhoneQueue } from "./handler";
import { citizenByPhone, citizenServices, loadSession, saveSession, type BotDeps } from "./services";
import { callTurn, startCall, type Heard, type Line } from "./voice-call";

/** Phone networks write the same Indian mobile number in several ways. */
export function callerNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  return /^91[6-9]\d{9}$/.test(number) ? number : null;
}

export interface Call {
  opening: Line[];
  /** Turns the caller's audio into words; null when nothing could be made out. */
  hear: (audio: Blob) => Promise<Heard | null>;
  turn: (heard: Heard | null) => Promise<{ say: Line[]; end: boolean }>;
}

export async function openCall(deps: BotDeps, phone: string): Promise<Call> {
  const { db, env } = deps;
  if ((env.BOT_RECEIPT_KEY ?? "").length < 32) throw new Error("BOT_RECEIPT_KEY is not set");
  const actor = await citizenByPhone(db, phone);
  const services = citizenServices(deps, actor, phone);
  const first = startCall();
  const opening = first.say;
  let state = first.state;

  return {
    opening,
    hear: async (audio) => {
      const { stage, lang } = state.session;
      try {
        // Before a language is chosen, the speech service works it out itself.
        return await deps.transcribe(audio, stage === "language" || !lang ? "unknown" : `${lang}-IN`, `bot:${actor}`);
      } catch (error) {
        logEvent("warn", "call.speech.failed", { error: error instanceof Error ? error.message : "unknown" });
        return null;
      }
    },
    turn: async (heard) => {
      const before = state.session.reports ?? [];
      try {
        const result = await callTurn(state, heard, services);
        state = result.state;
        const filed = (state.session.reports ?? []).filter((r) => !before.some((b) => b.report === r.report));
        if (filed.length) {
          await onPhoneQueue(phone, async () => {
            await saveSession(db, env, phone, remember(await loadSession(db, env, phone), filed));
          }).catch(() => logEvent("warn", "call.reports.not_listed", {}));
        }
        return { say: result.say, end: result.end };
      } catch (error) {
        const detail = error as { code?: unknown; message?: unknown };
        logEvent("error", "call.turn.failed", { code: detail?.code, error: String(detail?.message ?? "unknown") });
        const lang = state.session.lang ?? "en";
        const sorry = lang === "mr" ? "काहीतरी चुकले. पुन्हा सांगा." : lang === "hi" ? "कुछ गड़बड़ हुई। फिर से कहिए।" : "Something went wrong. Please say that again.";
        return { say: [{ text: sorry, lang }, ...state.asked], end: false };
      }
    },
  };
}
