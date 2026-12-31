import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { receiveWebhook, verifyWebhook } from "../../Backend/lib/bot/webhook";

const env = {
  WHATSAPP_PHONE_NUMBER_ID: "123456789012345",
  WHATSAPP_TOKEN: "t".repeat(40),
  WHATSAPP_APP_SECRET: "app-secret-for-tests",
  WHATSAPP_VERIFY_TOKEN: "verify-token-for-tests",
  NOTIFY_ALLOWLIST_PHONES: "9876543210",
};
const url = "https://bot.example.test/api/v1/whatsapp/webhook";

function payload(id: string, from = "919876543210", phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID) {
  return {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: phoneNumberId },
      messages: [{ from, id, type: "text", text: { body: "hi" } }],
    } }] }],
  };
}

function signed(body: unknown, secret = env.WHATSAPP_APP_SECRET) {
  const raw = JSON.stringify(body);
  const signature = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  return new Request(url, { method: "POST", headers: { "x-hub-signature-256": signature }, body: raw });
}

/** Runs one delivery, including the work deferred until after the response. */
async function deliver(request: Request, settings: Record<string, string> = env, status = 200) {
  const sent: { url: string; body: { to: string; type: string; text: { body: string } } }[] = [];
  const pending: Promise<void>[] = [];
  const response = await receiveWebhook(request, {
    env: settings,
    defer: (work) => void pending.push(work()),
    respond: async (_message, send) => send({ text: "हो, नमस्ते, Hello" }),
    fetcher: async (target, init) => {
      sent.push({ url: String(target), body: JSON.parse(String(init?.body)) });
      return new Response("{}", { status });
    },
  });
  await Promise.all(pending);
  return { response, sent };
}

test("Meta's verification request gets the challenge back", async () => {
  const query = "?hub.mode=subscribe&hub.challenge=4711&hub.verify_token=";
  const accepted = verifyWebhook(new Request(url + query + env.WHATSAPP_VERIFY_TOKEN), env);
  assert.equal(accepted.status, 200);
  assert.equal(await accepted.text(), "4711");
  assert.equal(verifyWebhook(new Request(url + query + "wrong"), env).status, 403);
  assert.equal(verifyWebhook(new Request(url + query), {}).status, 403);
});

test("a message is handed to the chat and its reply is sent", async () => {
  const { response, sent } = await deliver(signed(payload("wamid.hi")));
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.url, "https://graph.facebook.com/v23.0/123456789012345/messages");
  assert.equal(sent[0]!.body.to, "919876543210");
  assert.equal(sent[0]!.body.type, "text");
  assert.equal(sent[0]!.body.text.body, "हो, नमस्ते, Hello");
});

test("a redelivered message is answered once", async () => {
  assert.equal((await deliver(signed(payload("wamid.again")))).sent.length, 1);
  assert.equal((await deliver(signed(payload("wamid.again")))).sent.length, 0);
});

test("unsigned and wrongly signed requests are refused", async () => {
  const wrong = await deliver(signed(payload("wamid.forged"), "another-secret"));
  assert.equal(wrong.response.status, 401);
  assert.equal(wrong.sent.length, 0);
  const none = await deliver(new Request(url, { method: "POST", body: JSON.stringify(payload("wamid.bare")) }));
  assert.equal(none.response.status, 401);
});

test("without an app secret nothing is accepted", async () => {
  const { response, sent } = await deliver(signed(payload("wamid.unset")), { ...env, WHATSAPP_APP_SECRET: "" });
  assert.equal(response.status, 503);
  assert.equal(sent.length, 0);
});

test("numbers outside the allowlist and other business numbers get no reply", async () => {
  const stranger = await deliver(signed(payload("wamid.stranger", "919999999999")));
  assert.equal(stranger.response.status, 200);
  assert.equal(stranger.sent.length, 0);
  assert.equal((await deliver(signed(payload("wamid.other", "919876543210", "999999999999")))).sent.length, 0);
});

test("delivery receipts and unreadable bodies are acknowledged without a reply", async () => {
  const receipts = { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    metadata: { phone_number_id: env.WHATSAPP_PHONE_NUMBER_ID }, statuses: [{ id: "wamid.x", status: "read" }],
  } }] }] };
  for (const body of [receipts, { object: "page" }, null]) {
    const { response, sent } = await deliver(signed(body));
    assert.equal(response.status, 200);
    assert.equal(sent.length, 0);
  }
});

test("an oversized body is refused", async () => {
  const { response } = await deliver(signed({ padding: "x".repeat(3 * 1024 * 1024) }));
  assert.equal(response.status, 413);
});

test("a failed reply does not fail the delivery", async () => {
  const { response, sent } = await deliver(signed(payload("wamid.fail")), env, 401);
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
});
