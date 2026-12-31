/**
 * Sends queued citizen notices and officer alerts by email (SMTP) and WhatsApp
 * (Meta Cloud API). Only addresses on the allowlist receive anything, so a demo
 * can never message a stranger. Addresses and message bodies are never logged.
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
  /** The moment being announced; it picks the WhatsApp template. */
  kind?: string;
  /** Absent for a citizen notice. */
  audience?: "OFFICER";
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

const TEMPLATE_SETTING: Readonly<Record<string, string>> = {
  ESCALATED: "WHATSAPP_TEMPLATE_ESCALATED",
  GRIEVANCE_ESCALATED: "WHATSAPP_TEMPLATE_ESCALATED",
  GRIEVANCE_REOPENED: "WHATSAPP_TEMPLATE_ESCALATED",
  NEEDS_INFO: "WHATSAPP_TEMPLATE_ACTION",
  ANSWERED: "WHATSAPP_TEMPLATE_ACTION",
  GRIEVANCE_RESOLVED: "WHATSAPP_TEMPLATE_CLOSED",
};

/** A moment without an approved template of its own uses the shared one. */
export function whatsappTemplate(kind: string, env: Env): string {
  return env[TEMPLATE_SETTING[kind] ?? ""] || env.WHATSAPP_TEMPLATE_NAME || "grievance_update";
}

/** Officer alerts go to one configured contact. Empty when none is set. */
export function officerAddress(channel: OutboundMessage["channel"], env: Env): string {
  return channel === "EMAIL"
    ? (env.NOTIFY_OFFICER_EMAIL ?? "").trim()
    : digitsWithCountry(env.NOTIFY_OFFICER_PHONE ?? "");
}

export function emailSubject(message: Pick<OutboundMessage, "report" | "audience">): string {
  return message.audience === "OFFICER"
    ? `[Officer] Grievance ${message.report}`
    : `[Citizen] Update on grievance ${message.report}`;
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
    subject: emailSubject(message),
    text: message.body,
  });
}

async function sendWhatsApp(message: OutboundMessage, env: Env): Promise<void> {
  // Someone who chatted in the last day gets the news in the chat itself, which
  // needs no approved template.
  if (message.audience !== "OFFICER" && env.BOT_RECEIPT_KEY) {
    const { sendChatNotice } = await import("@/lib/bot/notices");
    if (await sendChatNotice(message, env)) return;
  }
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
        name: whatsappTemplate(message.kind ?? "", env),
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

interface Queue {
  claim: string;
  finish: string;
  address: (message: OutboundMessage) => OutboundMessage;
}

const queues = (env: Env): readonly Queue[] => [
  { claim: "claim_citizen_messages", finish: "finish_citizen_message", address: (message) => message },
  {
    claim: "claim_staff_messages",
    finish: "finish_staff_message",
    address: (message) => ({ ...message, address: officerAddress(message.channel, env), language: null, audience: "OFFICER" }),
  },
];

async function drain(db: ReturnType<typeof getSupabaseAdmin>, queue: Queue, env: Env): Promise<void> {
  const { data, error } = await db.rpc(queue.claim, { p_limit: 10 });
  if (error || !Array.isArray(data)) {
    // PGRST202: the database does not have this queue yet.
    if (error && error.code !== "PGRST202") {
      logEvent("warn", "citizen.delivery.claim_failed", { code: error.code, error: error.message });
    }
    return;
  }
  for (const claimed of data as OutboundMessage[]) {
    const message = queue.address(claimed);
    let status = "SIMULATED_SENT";
    let failure: string | null = null;
    if (message.address && isConfigured(message.channel, env) && isAllowed(message.channel, message.address, env)) {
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
    await db.rpc(queue.finish, { p_id: message.id, p_status: status, p_error: failure });
  }
}

/** Never throws: a notice must not fail the action that caused it. */
export async function deliverCitizenMessages(env: Env = process.env): Promise<void> {
  try {
    const db = getSupabaseAdmin();
    for (const queue of queues(env)) await drain(db, queue, env);
  } catch (error) {
    logEvent("warn", "citizen.delivery.unavailable", { error: error instanceof Error ? error.name : "unknown" });
  }
}
