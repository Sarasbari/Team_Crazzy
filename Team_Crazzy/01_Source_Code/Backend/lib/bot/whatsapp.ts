/**
 * WhatsApp Cloud API wire format for the citizen chatbot: who sent what, whether
 * Meta really sent it, and how to reply. Numbers and message text are never logged.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const SEND_TIMEOUT_MS = 10_000;

export type Env = Readonly<Record<string, string | undefined>>;
export type Fetcher = typeof fetch;

export interface Inbound {
  id: string;
  from: string;
  type: string;
  /** Typed text, or the caption of a photo. */
  text?: string;
  /** Id of a tapped reply button. */
  button?: string;
  /** Media id of a voice note or audio file. */
  audio?: string;
  /** Media id of a photo. */
  photo?: string;
}

const message = z.object({
  id: z.string().min(1),
  from: z.string().regex(/^\d{8,15}$/),
  type: z.string().min(1),
  text: z.object({ body: z.string() }).optional(),
  interactive: z.object({ button_reply: z.object({ id: z.string() }).optional() }).optional(),
  audio: z.object({ id: z.string().regex(/^\d+$/) }).optional(),
  image: z.object({ id: z.string().regex(/^\d+$/), caption: z.string().optional() }).optional(),
});

const delivery = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({
    changes: z.array(z.object({
      field: z.string(),
      value: z.object({
        metadata: z.object({ phone_number_id: z.string() }).optional(),
        messages: z.array(z.unknown()).optional(),
      }),
    })),
  })),
});

/** Messages addressed to our number. Delivery receipts and anything unreadable give none. */
export function parseInbound(payload: unknown, phoneNumberId: string): Inbound[] {
  const parsed = delivery.safeParse(payload);
  if (!parsed.success) return [];
  return parsed.data.entry
    .flatMap((entry) => entry.changes)
    .filter((change) => change.field === "messages" && change.value.metadata?.phone_number_id === phoneNumberId)
    .flatMap((change) => change.value.messages ?? [])
    .flatMap((raw) => {
      const item = message.safeParse(raw);
      if (!item.success) return [];
      const { id, from, type, text, interactive, audio, image } = item.data;
      const body = text?.body ?? image?.caption;
      const button = interactive?.button_reply?.id;
      return [{ id, from, type, ...(body ? { text: body } : {}), ...(button ? { button } : {}),
        ...(audio ? { audio: audio.id } : {}), ...(image ? { photo: image.id } : {}) }];
    });
}

/** `X-Hub-Signature-256` is an HMAC of the exact bytes received, keyed with the app secret. */
export function hasValidSignature(raw: Uint8Array, header: string | null, appSecret: string): boolean {
  const expected = "sha256=" + createHmac("sha256", appSecret).update(raw).digest("hex");
  return sameSecret(header ?? "", expected);
}

/** Compares digests so that neither length nor content leaks through timing. */
export function sameSecret(candidate: string, expected: string): boolean {
  const hash = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(hash(candidate), hash(expected));
}

/** A 30-second voice note is around 100 KB. */
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const MEDIA_TIMEOUT_MS = 15_000;
/** Where Meta serves media from. The access token goes nowhere else. */
const MEDIA_HOSTS = /\.(fbsbx|facebook|whatsapp)\.(com|net)$/;
const mediaInfo = z.object({ url: z.url(), mime_type: z.string().min(1), file_size: z.coerce.number().optional() });

/** Fetches a file a person sent: its address first, then its bytes. */
export async function downloadMedia(mediaId: string, env: Env, fetcher: Fetcher = fetch): Promise<Blob> {
  if (!/^\d+$/.test(mediaId)) throw new Error("Bad media id");
  const get = async (url: string) => {
    const response = await fetcher(url, {
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`WhatsApp media HTTP ${response.status}`);
    return response;
  };
  const version = env.WHATSAPP_API_VERSION || "v23.0";
  const info = mediaInfo.parse(await (await get(`https://graph.facebook.com/${version}/${mediaId}`)).json());
  const address = new URL(info.url);
  if (address.protocol !== "https:" || !MEDIA_HOSTS.test(address.hostname)) throw new Error("Unexpected media host");
  if ((info.file_size ?? 0) > MAX_MEDIA_BYTES) throw new Error("Media too large");
  const bytes = await (await get(info.url)).arrayBuffer();
  if (bytes.byteLength > MAX_MEDIA_BYTES) throw new Error("Media too large");
  return new Blob([bytes], { type: info.mime_type });
}

/** Meta's limits for a text body and for the body above reply buttons. */
const TEXT_LIMIT = 4096;
const BUTTON_BODY_LIMIT = 1024;

/** Free-form messages, which Meta delivers only within 24 hours of the person's last one. */
async function post(to: string, content: Record<string, unknown>, env: Env, fetcher: Fetcher): Promise<void> {
  const version = env.WHATSAPP_API_VERSION || "v23.0";
  const response = await fetcher(`https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, ...content }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (response.ok) return;
  const failure = (await response.json().catch(() => null)) as { error?: { code?: number } } | null;
  throw new Error(`WhatsApp HTTP ${response.status} code ${failure?.error?.code ?? "unknown"}`);
}

/** Puts a JPEG on Meta's servers so that a message can show it. */
async function uploadImage(image: string, env: Env, fetcher: Fetcher): Promise<string> {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/jpeg");
  form.append("file", new Blob([new Uint8Array(Buffer.from(image, "base64"))], { type: "image/jpeg" }), "photo.jpg");
  const version = env.WHATSAPP_API_VERSION || "v23.0";
  const response = await fetcher(`https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/media`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
    body: form,
    signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`WhatsApp media HTTP ${response.status}`);
  return z.object({ id: z.string().min(1) }).parse(await response.json()).id;
}

/** Sends a reply, splitting text that is too long for one message or for a button body. */
export async function sendReply(
  to: string,
  reply: { text: string; quote?: string; image?: string; buttons?: { id: string; title: string }[] },
  env: Env,
  fetcher: Fetcher = fetch,
): Promise<void> {
  if (reply.image) {
    // A photo that cannot be sent must not hold back the question that follows it.
    try {
      const id = await uploadImage(reply.image, env, fetcher);
      await post(to, { type: "image", image: { id, caption: reply.text } }, env, fetcher);
    } catch {
      await post(to, { type: "text", text: { body: reply.text + " (photo unavailable)" } }, env, fetcher);
    }
    return;
  }
  const fits = !!reply.buttons?.length && reply.text.length <= BUTTON_BODY_LIMIT;
  if (!fits) {
    for (let at = 0; at < reply.text.length; at += TEXT_LIMIT) {
      await post(to, { type: "text", text: { body: reply.text.slice(at, at + TEXT_LIMIT) } }, env, fetcher);
    }
  }
  if (!reply.buttons?.length) return;
  await post(to, {
    // Shown above the message, so a question can point at one photo.
    ...(reply.quote ? { context: { message_id: reply.quote } } : {}),
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: fits ? reply.text : "⬇️" },
      action: { buttons: reply.buttons.map(({ id, title }) => ({ type: "reply", reply: { id, title } })) },
    },
  }, env, fetcher);
}
