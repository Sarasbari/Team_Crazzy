/**
 * Receives WhatsApp deliveries. Meta retries anything not answered with 200, so
 * the request is acknowledged first and replies are sent afterwards.
 */
import { logEvent } from "@/lib/observability/logger";
import { jsonError } from "@/lib/http/responses";
import { rejectOversizedBody } from "@/lib/http/guards";
import { isAllowed, isConfigured } from "@/lib/services/citizen-delivery";
import type { Send } from "./handler";
import { hasValidSignature, parseInbound, sameSecret, sendReply, type Env, type Fetcher, type Inbound } from "./whatsapp";

/** Meta's largest webhook payload. */
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const REMEMBERED_IDS = 500;

export interface WebhookDeps {
  env: Env;
  /** Runs work after the response has been sent. */
  defer: (work: () => Promise<void>) => void;
  /** Takes one message and sends whatever should follow it. */
  respond: (message: Inbound, send: Send) => Promise<void>;
  fetcher?: Fetcher;
}

/** Held in memory: enough for one demo server, lost on restart. */
const seen = new Set<string>();

function firstSighting(id: string): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  if (seen.size > REMEMBERED_IDS) seen.delete(seen.values().next().value!);
  return true;
}

/** The one-time check Meta makes when the callback URL is saved. */
export function verifyWebhook(request: Request, env: Env): Response {
  const query = new URL(request.url).searchParams;
  const expected = env.WHATSAPP_VERIFY_TOKEN ?? "";
  const accepted = !!expected && query.get("hub.mode") === "subscribe" &&
    sameSecret(query.get("hub.verify_token") ?? "", expected);
  return accepted
    ? new Response(query.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } })
    : new Response(null, { status: 403 });
}

async function answer(messages: readonly Inbound[], { env, fetcher, respond }: WebhookDeps): Promise<void> {
  for (const message of messages) {
    // The same rule as every notice: a demo never messages an unlisted number.
    if (!isAllowed("WHATSAPP", message.from, env)) {
      logEvent("warn", "whatsapp.inbound.not_allowlisted", { type: message.type });
      continue;
    }
    try {
      await respond(message, (reply) => sendReply(message.from, reply, env, fetcher));
    } catch (error) {
      logEvent("warn", "whatsapp.reply.failed", { error: error instanceof Error ? error.message : "unknown" });
    }
  }
}

export async function receiveWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  const { env } = deps;
  if (!env.WHATSAPP_APP_SECRET || !isConfigured("WHATSAPP", env)) {
    logEvent("warn", "whatsapp.webhook.not_configured", {});
    return jsonError("WhatsApp is not configured.", 503, "WHATSAPP_NOT_CONFIGURED");
  }

  const oversized = rejectOversizedBody(request, MAX_BODY_BYTES);
  if (oversized) return oversized;
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength > MAX_BODY_BYTES) return jsonError("Request body is too large.", 413, "PAYLOAD_TOO_LARGE");

  if (!hasValidSignature(raw, request.headers.get("x-hub-signature-256"), env.WHATSAPP_APP_SECRET)) {
    logEvent("warn", "whatsapp.webhook.bad_signature", {});
    return jsonError("Signature check failed.", 401, "BAD_SIGNATURE");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const fresh = parseInbound(payload, env.WHATSAPP_PHONE_NUMBER_ID!).filter((message) => firstSighting(message.id));
  if (fresh.length) deps.defer(() => answer(fresh, deps));
  return new Response(null, { status: 200 });
}
