/**
 * Sends queued citizen notices by email (SMTP) and WhatsApp (Meta Cloud API).
 * Only addresses on the allowlist receive anything, so a demo can never message
 * a stranger. Addresses and message bodies are never logged.
 */
import { createTransport } from "nodemailer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { logEvent } from "@/lib/observability/logger";

const SEND_TIMEOUT_MS = 10_000;

export interface OutboundMessage {
  id: number;
  report: string;
  channel: "EMAIL" | "WHATSAPP";
  body: string;
  address: string;
  language: string | null;
}

type Env = Readonly<Record<string, string | undefined>>;

const digitsWithCountry = (value: string): string => {
  const digits = value.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
};

/** `NOTIFY_ALLOWLIST_*` is a comma list. `*` allows every consented address. */
export function isAllowed(channel: OutboundMessage["channel"], address: string, env: Env): boolean {
  const raw = channel === "EMAIL" ? env.NOTIFY_ALLOWLIST_EMAILS : env.NOTIFY_ALLOWLIST_PHONES;
  const entries = (raw ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  if (entries.includes("*")) return true;
  const normalise = channel === "EMAIL" ? (value: string) => value.toLowerCase() : digitsWithCountry;
  return entries.some((entry) => normalise(entry) === normalise(address));
}

export function isConfigured(channel: OutboundMessage["channel"], env: Env): boolean {
  return channel === "EMAIL"
    ? Boolean(env.SMTP_USER && env.SMTP_APP_PASSWORD)
    : /^\d{6,}$/.test(env.WHATSAPP_PHONE_NUMBER_ID ?? "") && (env.WHATSAPP_TOKEN ?? "").length > 30;
}

async function sendEmail(message: OutboundMessage, env: Env): Promise<void> {
  const transport = createTransport({
    host: env.SMTP_HOST || "smtp.gmail.com",
    port: Number(env.SMTP_PORT || 465),
    secure: Number(env.SMTP_PORT || 465) === 465,
    // Google shows app passwords in groups of four; the spaces are not part of it.
    auth: { user: env.SMTP_USER, pass: env.SMTP_APP_PASSWORD?.replace(/\s/g, "") },
    connectionTimeout: SEND_TIMEOUT_MS,
    socketTimeout: SEND_TIMEOUT_MS,
  });
  await transport.sendMail({
    from: { name: "NivaranOS demo", address: env.SMTP_USER! },
    to: message.address,
    subject: `Update on grievance ${message.report}`,
    text: message.body,
  });
}

async function sendWhatsApp(message: OutboundMessage, env: Env): Promise<void> {
  const version = env.WHATSAPP_API_VERSION || "v23.0";
  const language = message.language?.startsWith("mr") ? "mr" : message.language?.startsWith("hi") ? "hi" : "en";
  const response = await fetch(`https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: message.address,
      type: "template",
      template: {
        name: env.WHATSAPP_TEMPLATE_NAME || "grievance_update",
        language: { code: language },
        components: [{ type: "body", parameters: [{ type: "text", text: message.report }] }],
      },
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (response.ok) return;
  const failure = (await response.json().catch(() => null)) as { error?: { code?: number } } | null;
  throw new Error(`WhatsApp HTTP ${response.status} code ${failure?.error?.code ?? "unknown"}`);
}

/** Never throws: a notice must not fail the action that caused it. */
export async function deliverCitizenMessages(env: Env = process.env): Promise<void> {
  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("claim_citizen_messages", { p_limit: 10 });
    if (error || !Array.isArray(data)) {
      if (error) logEvent("warn", "citizen.delivery.claim_failed", { code: error.code, error: error.message });
      return;
    }
    for (const message of data as OutboundMessage[]) {
      let status = "SIMULATED_SENT";
      let failure: string | null = null;
      if (isConfigured(message.channel, env) && isAllowed(message.channel, message.address, env)) {
        try {
          await (message.channel === "EMAIL" ? sendEmail : sendWhatsApp)(message, env);
          status = "SENT";
        } catch (cause) {
          status = "FAILED";
          const code = (cause as { code?: unknown }).code;
          // SMTP errors can quote the recipient, so only their code is kept.
          failure = message.channel === "EMAIL" ? `SMTP ${String(code ?? "error")}` : (cause as Error).message;
          logEvent("warn", "citizen.delivery.failed", { channel: message.channel, error: failure });
        }
      }
      await db.rpc("finish_citizen_message", { p_id: message.id, p_status: status, p_error: failure });
    }
  } catch (error) {
    logEvent("warn", "citizen.delivery.unavailable", { error: error instanceof Error ? error.name : "unknown" });
  }
}
