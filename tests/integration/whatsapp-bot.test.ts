/** A whole WhatsApp chat against the real migrations: profile, report, officer queue. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PGlite } from "@electric-sql/pglite";

import { openCall } from "@/lib/bot/call";
import { handleMessage } from "@/lib/bot/handler";
import type { Reply } from "@/lib/bot/conversation";
import { digest } from "@/lib/auth/receipt";
import { setSupabaseAdminForTest } from "@/lib/db/supabase";
import sharp from "sharp";
import { resolutionFixture } from "./resolution-fixture";

const RPC: Record<string, string[]> = {
  citizen_account: ["p_actor", "p_input"],
  create_intake: ["p_key", "p_hash", "p_row"],
  resolution_workspace: ["p_auth", "p_op", "p_input"],
  save_contact: ["p_id", "p_hash", "p_email", "p_phone"],
  claim_citizen_messages: ["p_limit"],
  save_citizen_case: ["p_owner", "p_case", "p_digest"],
};

/** Just enough of the Supabase client, run against the in-memory database. */
function client(db: PGlite) {
  const users: { id: string; phone: string; phone_confirmed_at: string }[] = [];
  const failure = (error: unknown) => ({ data: null, error: { code: (error as { code?: string }).code, message: String((error as Error).message) } });
  return {
    users,
    db: {
      auth: { admin: {
        listUsers: async () => ({ data: { users }, error: null }),
        createUser: async ({ phone }: { phone: string }) => {
          const user = { id: randomUUID(), phone, phone_confirmed_at: new Date().toISOString() };
          users.push(user);
          return { data: { user }, error: null };
        },
      } },
      rpc: async (name: string, args: Record<string, unknown>) => {
        const names = RPC[name];
        if (!names) return { data: null, error: { code: "PGRST202", message: name } };
        const values = names.map((key) => (args[key] !== null && typeof args[key] === "object" ? JSON.stringify(args[key]) : args[key]));
        try {
          const { rows } = await db.query<{ v: unknown }>(`select ${name}(${names.map((_, i) => `$${i + 1}`)}) v`, values);
          return { data: rows[0]!.v, error: null };
        } catch (error) {
          return failure(error);
        }
      },
      from: (table: string) => ({
        select: (columns: string) => {
          const run = async (where: string, values: unknown[]) =>
            (await db.query(`select ${columns} from ${table} ${where}`, values)).rows;
          return {
            eq: (column: string, value: string) => ({
              maybeSingle: async () => ({ data: (await run(`where ${column}=$1`, [value]))[0] ?? null, error: null }),
            }),
            order: async (column: string) => ({ data: await run(`order by ${column}`, []), error: null }),
          };
        },
        upsert: async (row: { owner: string; state: unknown; updated_at: string }) => {
          await db.query(
            `insert into ${table}(owner,state,updated_at) values($1,$2,$3)
             on conflict(owner) do update set state=excluded.state,updated_at=excluded.updated_at`,
            [row.owner, JSON.stringify(row.state), row.updated_at],
          );
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient,
  };
}

test("a chat on WhatsApp files a report that reaches the officer queue", async (t) => {
  const f = await resolutionFixture();
  t.after(() => f.db.close());
  const stub = client(f.db);
  const hook = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  setSupabaseAdminForTest(stub.db);
  t.after(() => {
    setSupabaseAdminForTest(null);
    if (hook === undefined) delete process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
    else process.env.NIVARAN_ENABLE_TEST_DB_HOOK = hook;
  });

  const env = { BOT_RECEIPT_KEY: "k".repeat(32), RESOLUTION_ENABLED: "true", WHATSAPP_TOKEN: "t".repeat(40) };
  const analyzed: string[] = [];
  // Analysis itself needs the model; leaving the report pending exercises the citizen's category choice.
  const overrides = {
    db: stub.db,
    analyze: async (report: string) => void analyzed.push(report),
    // Stands in for Meta's media servers and the speech service.
    fetcher: (async (url: string | URL) => String(url).startsWith("https://graph.facebook.com/")
      ? Response.json({ url: "https://lookaside.fbsbx.com/" + String(url).split("/").at(-1), mime_type: "audio/ogg" })
      : new Response(String(url).endsWith("/999")
        ? new Uint8Array(await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#555" } }).png().toBuffer())
        : new Uint8Array(10))) as typeof fetch,
    transcribe: async () => ({ text: "The streetlight is not working in CIDCO since yesterday.", protected: false }),
  };
  let replies: Reply[] = [];
  const send = async (text?: string, button?: string) => {
    replies = [];
    await handleMessage(
      { id: randomUUID(), from: "919876543210", type: button ? "interactive" : "text", text, button },
      env, async (reply) => void replies.push(reply), overrides,
    );
    return replies.at(-1)!.text;
  };

  await send("hi");
  await send(undefined, "lang:en");
  await send("Asha Patil");
  await send("Vazirabad");
  await send("House 4, main road");
  await send("pothole in the road near Vazirabad since three days");
  const summary = await send("done");
  assert.match(summary, /Check your report/);
  const receipt = await send(undefined, "send");
  const report = /GRV-\d+/.exec(receipt)?.[0];
  assert.ok(report, receipt);
  assert.deepEqual(analyzed, [report]);
  assert.equal(stub.users.length, 1);

  const row = (await f.db.query<Record<string, unknown>>(
    "select category_id,data_origin,normalized_taluka,normalized_locality,language from grievances where grievance_id=$1", [report])).rows[0]!;
  assert.deepEqual(row, { category_id: "C001", data_origin: "LIVE", normalized_taluka: "Nanded", normalized_locality: "Vazirabad", language: "en-IN" });

  // A place the list does not know, and a tapped Confirm that arrives twice.
  await send("big pothole beside the old banyan tree");
  await send("done");
  const second = /GRV-\d+/.exec(await send(undefined, "send"))?.[0];
  assert.ok(second && second !== report);
  await send(undefined, "send");
  assert.equal((await f.db.query("select 1 from grievances where grievance_id=any($1::text[])", [[report, second]])).rows.length, 2);
  assert.equal((await f.db.query<{ n: number }>("select count(*)::int n from grievances where data_origin='LIVE' and complaint_text like '%banyan%'")).rows[0]!.n, 1);

  // Two problems in one message become two reports, each with its own type.
  await send("There is a big pothole on the main road near Vazirabad market, and the streetlight next to it has not been working for three days.");
  assert.match(await send(undefined, "same:yes"), /2\. /);
  const pair = (await send(undefined, "send")).match(/GRV-\d+/g) ?? [];
  assert.equal(pair.length, 2);
  const filed = (await f.db.query<{ category_id: string; normalized_locality: string }>(
    "select category_id,normalized_locality from grievances where grievance_id=any($1::text[]) order by grievance_id", [pair])).rows;
  assert.deepEqual(filed, [
    { category_id: "C001", normalized_locality: "Vazirabad" },
    { category_id: "C009", normalized_locality: "Vazirabad" },
  ]);

  // A voice note becomes a report like a typed message.
  await handleMessage({ id: randomUUID(), from: "919876543210", type: "audio", audio: "111222333" },
    env, async (reply) => void replies.push(reply), overrides);
  await send("done");
  const spoken = /GRV-\d+/.exec(await send(undefined, "send"))?.[0];
  const heard = (await f.db.query<{ complaint_text: string; category_id: string }>(
    "select complaint_text,category_id from grievances where grievance_id=$1", [spoken])).rows[0];
  assert.match(heard!.complaint_text, /streetlight is not working in CIDCO/);
  assert.equal(heard!.category_id, "C009");

  // A photo is shrunk, saved with its report and marked as not checked.
  await handleMessage({ id: randomUUID(), from: "919876543210", type: "image", photo: "999", text: "broken road near CIDCO bus stop" },
    env, async (reply) => void replies.push(reply), overrides);
  await send("done");
  const pictured = /GRV-\d+/.exec(await send(undefined, "send"))?.[0];
  const files = (await f.db.query<{ attachments: { src: string; share: boolean }[] }>(
    "select attachments from case_intake_private where report=$1", [pictured])).rows[0]!.attachments;
  assert.equal(files.length, 1);
  assert.equal(files[0]!.share, false);
  const saved = await sharp(Buffer.from(files[0]!.src.split(",")[1]!, "base64")).metadata();
  assert.deepEqual([saved.format, saved.width], ["jpeg", 1200]);

  // Status, an officer's question and the answer, then a confirmed fix.
  assert.ok((await f.db.query("select 1 from citizen_cases where grievance_id=$1", [report])).rows.length, "listed under My cases");
  await f.db.query("update resolution_cases set stage='NEEDS_INFO',public_note='Which side of the road?' where report=$1", [pictured]);
  replies = [];
  await send("status");
  const listed = replies.map((r) => r.text).join("\n");
  assert.ok(listed.includes(pictured!), listed);
  assert.match(listed, /Which side of the road/);
  await send(undefined, "answer:" + pictured);
  assert.match(await send("The side near the bus stop"), /Sent to the officer/);
  const stageOf = async () => (await f.db.query<{ stage: string; outcome: string | null }>(
    "select stage,outcome from resolution_cases where report=$1", [pictured])).rows[0]!;
  assert.equal((await stageOf()).stage, "ROUTING");
  await f.db.query("update resolution_cases set stage='CLOSED',outcome='OFFICER_COMPLETED' where report=$1", [pictured]);
  assert.match(await send(undefined, "fix:" + pictured), /confirmed/);
  assert.equal((await stageOf()).outcome, "CITIZEN_CONFIRMED");

  const officer = f.members.find((m) => m.person === "Mira")!;
  const session = digest(randomUUID());
  await f.rpc(digest(f.codes[officer.id]!), "login", { member: officer.id, session });
  const queue = await f.rpc(session, "list", { filter: "all", offset: 0, limit: 10, search: report });
  const item = (queue.cases as { report: string; reporter?: string }[])[0];
  assert.equal(item?.report, report);
  // The officer works the report without learning who sent it.
  assert.doesNotMatch(JSON.stringify(queue), /Asha Patil|9876543210|"reporter"/);

  const contact = (await f.db.query<{ phone: string }>("select phone from citizen_contacts where report=$1", [report])).rows[0];
  assert.equal(contact?.phone, "919876543210");
  const chat = (await f.db.query<{ owner: string; text: string }>("select owner,state->>'text' text from bot_sessions")).rows;
  assert.equal(chat.length, 1);
  assert.equal(chat[0]!.text, "");
  assert.ok(!chat[0]!.owner.includes("9876543210"));
});

test("a phone call files a report that WhatsApp can then track", async (t) => {
  const f = await resolutionFixture();
  t.after(() => f.db.close());
  const stub = client(f.db);
  const hook = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  setSupabaseAdminForTest(stub.db);
  t.after(() => {
    setSupabaseAdminForTest(null);
    if (hook === undefined) delete process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
    else process.env.NIVARAN_ENABLE_TEST_DB_HOOK = hook;
  });

  const env = { BOT_RECEIPT_KEY: "k".repeat(32), RESOLUTION_ENABLED: "true" };
  const limits: (string | undefined)[] = [];
  const deps = {
    db: stub.db,
    env,
    analyze: async () => {},
    transcribe: async (_audio: Blob, language: string, caller?: string) => {
      limits.push(caller);
      return { text: language, protected: false };
    },
  };
  const call = await openCall(deps, "919812345678");
  assert.equal((await call.hear(new Blob()))?.text, "unknown", "the first answer picks the language");
  const say = async (text: string) => (await call.turn({ text, protected: false })).say.map((l) => l.text).join(" ");

  await say("English");
  assert.equal((await call.hear(new Blob()))?.text, "en-IN");
  assert.match(limits[0]!, /^bot:/, "each caller has their own speech allowance");
  for (const answer of ["Ravi Shinde", "yes", "Vazirabad", "yes", "house 9, station road", "yes"]) await say(answer);
  await say("pothole in the road near Vazirabad since three days");
  assert.match(await say("that's all"), /Say yes to send/);
  assert.match(await say("yes"), /receipt number is G R V/);

  const row = (await f.db.query<{ grievance_id: string; category_id: string; language: string }>(
    "select grievance_id,category_id,language from grievances where data_origin='LIVE'")).rows;
  assert.equal(row.length, 1);
  assert.deepEqual([row[0]!.category_id, row[0]!.language], ["C001", "en-IN"]);
  const report = row[0]!.grievance_id;
  assert.ok((await f.db.query("select 1 from resolution_cases where report=$1", [report])).rows.length, "in the officer queue");

  const replies: Reply[] = [];
  const whatsapp = (text?: string, button?: string) => handleMessage(
    { id: randomUUID(), from: "919812345678", type: "text", text, button },
    env, async (reply) => void replies.push(reply), deps,
  );
  await whatsapp("hi");
  await whatsapp(undefined, "lang:en");
  await whatsapp("status");
  assert.ok(replies.some((reply) => reply.text.includes(report)), "listed in the WhatsApp chat");
});
