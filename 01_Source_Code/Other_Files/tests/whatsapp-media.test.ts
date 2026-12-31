import test from "node:test";
import assert from "node:assert/strict";
import { downloadMedia, parseInbound, sendReply } from "../../Backend/lib/bot/whatsapp";

const env = { WHATSAPP_TOKEN: "t".repeat(40), WHATSAPP_PHONE_NUMBER_ID: "123456789012345" };

test("a voice note arrives as a media id", () => {
  const [message] = parseInbound({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    metadata: { phone_number_id: env.WHATSAPP_PHONE_NUMBER_ID },
    messages: [{ id: "wamid.v", from: "919876543210", type: "audio", audio: { id: "111222333", mime_type: "audio/ogg; codecs=opus" } }],
  } }] }] }, env.WHATSAPP_PHONE_NUMBER_ID);
  assert.equal(message!.audio, "111222333");
});

function meta(url: string, bytes = 100) {
  const asked: { url: string; authorised: boolean }[] = [];
  const fetcher = (async (target: string | URL, init?: RequestInit) => {
    asked.push({ url: String(target), authorised: new Headers(init?.headers).get("authorization") === "Bearer " + env.WHATSAPP_TOKEN });
    return String(target).startsWith("https://graph.facebook.com/")
      ? Response.json({ url, mime_type: "audio/ogg; codecs=opus", file_size: bytes })
      : new Response(new Uint8Array(bytes));
  }) as typeof fetch;
  return { asked, fetcher };
}

test("media is looked up, then downloaded with the token", async () => {
  const { asked, fetcher } = meta("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1");
  const audio = await downloadMedia("111222333", env, fetcher);
  assert.equal(audio.size, 100);
  assert.match(audio.type, /^audio\/ogg/);
  assert.deepEqual(asked.map((a) => a.authorised), [true, true]);
});

test("the token is never sent to a host that is not Meta's", async () => {
  for (const url of ["https://fbsbx.com.example.test/a", "http://lookaside.fbsbx.com/a", "https://evilfbsbx.com/a"]) {
    const { asked, fetcher } = meta(url);
    await assert.rejects(downloadMedia("111222333", env, fetcher));
    assert.equal(asked.length, 1, url);
  }
});

test("oversized media and odd ids are refused", async () => {
  const big = meta("https://lookaside.fbsbx.com/a", 6 * 1024 * 1024);
  await assert.rejects(downloadMedia("111222333", env, big.fetcher));
  assert.equal(big.asked.length, 1);
  const odd = meta("https://lookaside.fbsbx.com/a");
  await assert.rejects(downloadMedia("../me", env, odd.fetcher));
  assert.equal(odd.asked.length, 0);
});

test("a photo arrives with its caption, and a reply can quote it", async () => {
  const [message] = parseInbound({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    metadata: { phone_number_id: env.WHATSAPP_PHONE_NUMBER_ID },
    messages: [{ id: "wamid.p", from: "919876543210", type: "image", image: { id: "555", caption: "broken road" } }],
  } }] }] }, env.WHATSAPP_PHONE_NUMBER_ID);
  assert.equal(message!.photo, "555");
  assert.equal(message!.text, "broken road");

  const bodies: { context?: { message_id: string } }[] = [];
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response("{}");
  }) as typeof fetch;
  await sendReply("919876543210", { text: "which?", quote: "wamid.p", buttons: [{ id: "part:0", title: "1" }] }, env, fetcher);
  assert.equal(bodies[0]!.context?.message_id, "wamid.p");
});
