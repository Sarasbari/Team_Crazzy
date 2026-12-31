import test from "node:test";
import assert from "node:assert/strict";
import { progressText, type CaseHistory, type Tracked } from "../../Backend/lib/bot/status";
import { newSession, step, type Services, type Session } from "../../Backend/lib/bot/conversation";
import { sendReply } from "../../Backend/lib/bot/whatsapp";

const t = (en: string) => en;
const at = "2026-12-01T10:00:00Z";
const none: CaseHistory = { rating: null, escalations: [] };
const ref = { report: "GRV-00042", category: "C001" };
const text = (row: Partial<Tracked>, history: CaseHistory = none) => progressText(
  t, ref, { stage: "STARTED", timeline: [{ stage: "ROUTING", at }, { stage: "STARTED", at }], ...row },
  history, () => "Potholes", Date.parse("2026-12-10T10:00:00Z"),
);
const closed = [{ stage: "ROUTING", at }, { stage: "VERIFY", at }, { stage: "CLOSED", at }];

test("a late report says how late and who it moved up to", () => {
  const shown = text({ due: "2026-12-07T10:00:00Z" }, { rating: null, escalations: [{ level: 1, at }] });
  assert.match(shown, /✅ Work started/);
  assert.match(shown, /⬜ Work done/);
  assert.match(shown, /Overdue by 3 day/);
  assert.match(shown, /Moved up to the supervisor/);
});

test("work an officer completed is done but still awaits the citizen", () => {
  const shown = text({ stage: "CLOSED", outcome: "OFFICER_COMPLETED", timeline: closed });
  assert.match(shown, /✅ Work done/);
  assert.match(shown, /⬜ Your confirmation/);
  assert.match(text({ stage: "CLOSED", outcome: "CITIZEN_CONFIRMED", timeline: closed }), /✅ Confirmed by you/);
});

test("an administrative closure does not claim the work was done", () => {
  const shown = text({ stage: "CLOSED", outcome: "ADMINISTRATIVE", timeline: [{ stage: "ROUTING", at }, { stage: "CLOSED", at }] });
  assert.match(shown, /⬜ Work done/);
  assert.match(shown, /✅ Closed/);
});

test("a private code never becomes part of a complaint", async () => {
  const session: Session = { ...newSession(), lang: "en", stage: "describe" };
  const services = { link: async () => null } as unknown as Services;
  const code = "a".repeat(64);
  for (const message of [code, `my code is ${code}`, `GRV-00801 ${code}`]) {
    const result = await step(session, { type: "text", text: message }, services);
    assert.ok(!JSON.stringify(result.session).includes(code), message);
    assert.equal(result.session.text, "", message);
  }
});

test("a photo that cannot be uploaded still leaves its caption", async () => {
  const sent: string[] = [];
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).endsWith("/media")) return new Response("no", { status: 500 });
    sent.push(String(init?.body));
    return Response.json({});
  }) as typeof fetch;
  await sendReply("919876543210", { text: "GRV-00042 · After the work", image: "aGk=" }, {}, fetcher);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!, /After the work \(photo unavailable\)/);
});
