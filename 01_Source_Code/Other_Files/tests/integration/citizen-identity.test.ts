/** No staff role receives a citizen's name, profile photo or contact details. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

const PORTRAIT = "data:image/jpeg;base64,UE9SVFJBSVQ=";
/** The citizen's name, phone, email and profile photo, however they reach a response. */
const IDENTITY = /Sunita(?!nagar)|Deshmukh|9876543210|98765 43210|sunita@example|UE9SVFJBSVQ|"reporter"|"portrait"/i;

async function fixture() {
  const base = await resolutionFixture();
  const { db, members, codes, rpc } = base;
  async function login(person: string) {
    const id = members.find((m) => m.person === person)!.id;
    const token = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session: token });
    return token;
  }
  async function citizen(name: string, surname: string) {
    const id = randomUUID();
    const profile = {
      op: "profile", name, surname, taluka: "Nanded", locality: "New village",
      address: "House 4, temple road", phone: "9876543210", avatar: PORTRAIT,
    };
    await db.query("select citizen_account($1,$2)", [id, JSON.stringify(profile)]);
    return id;
  }
  return { ...base, login, citizen };
}

const filing = {
  category: "C003",
  description:
    "I am Sunita Deshmukh, phone 98765 43210, sunita@example.com. Broken water main near Sunitanagar gate",
  dialogue: [{ speaker: "citizen", body: "My name is SUNITA and the pipe burst" }],
  assessments: [{ state: "uncertain", reason: "Deshmukh stands beside a leaking pipe" }],
  attachments: [{ src: "problem-photo", share: true }],
  siteProof: {
    consent: true, landmark: "Behind the Deshmukh house", latitude: 19.14, longitude: 77.31,
    source: "device", capturedAt: new Date().toISOString(),
  },
};

test("officers, departments, field workers and the administrator never see who the citizen is", async (t) => {
  const { db, members, rpc, login, citizen } = await fixture();
  t.after(() => db.close());
  const officer = await login("Mira"),
    lead = await login("Lead D002"),
    crew = await login("Crew D002"),
    admin = await login("Dev");
  const residentId = await citizen("Sunita", "Deshmukh");
  const owner = digest(randomUUID());
  const { report } = await rpc(owner, "demo_intake", { ...filing, residentId, key: randomUUID() });

  const stored = await db.query<{ reporter: string | null; portrait: string | null }>(
    "select reporter,portrait from case_intake_private where report=$1",
    [report],
  );
  assert.deepEqual(stored.rows[0], { reporter: null, portrait: null }, "new cases keep no copy of name or face");

  // A case filed before this change already holds both. They must still never be sent.
  await db.query("update case_intake_private set reporter='Sunita Deshmukh', portrait=$2 where report=$1", [report, PORTRAIT]);

  const inbox = JSON.stringify(await rpc(officer, "list", {}));
  assert.doesNotMatch(inbox, IDENTITY, "officer queue");
  assert.match(inbox, /Broken water main/, "the problem itself is still described");
  assert.match(inbox, /Sunitanagar/, "a longer word that only contains the name is left alone");
  assert.match(inbox, /the pipe burst/, "the chat keeps its meaning");

  const evidence = await rpc(officer, "site_view", { report });
  assert.doesNotMatch(JSON.stringify(evidence), IDENTITY, "officer evidence");
  assert.deepEqual(evidence.attachments, ["problem-photo"], "photos of the problem stay");
  assert.match(String(evidence.landmark), /^Behind the .+ house$/);

  async function act(auth: string, action: string, params = {}) {
    const { revision } = await rpc(owner, "track", { report });
    return rpc(auth, auth === owner ? "respond" : "command", {
      report, key: randomUUID(), revision, action, note: "Pipe inspected at site", ...params,
    });
  }
  await act(officer, "ASSIGN", { department: "D002" });
  const outbox = await db.query<{ payload: unknown }>("select payload from notification_outbox where grievance_id=$1", [report]);
  assert.ok(outbox.rows.length, "the department is notified");
  assert.doesNotMatch(JSON.stringify(outbox.rows), IDENTITY, "department notification");
  assert.match(JSON.stringify(outbox.rows), /Broken water main/);

  assert.doesNotMatch(JSON.stringify(await rpc(lead, "list", {})), IDENTITY, "department queue");
  assert.doesNotMatch(JSON.stringify(await rpc(lead, "site_view", { report })), IDENTITY, "department evidence");

  await act(lead, "ACCEPT");
  await act(lead, "ALLOCATE", { worker: members.find((m) => m.person === "Crew D002")!.id });
  const job = JSON.stringify(await rpc(crew, "list", {}));
  assert.doesNotMatch(job, IDENTITY, "field worker job");
  assert.match(job, /Broken water main/);
  assert.doesNotMatch(JSON.stringify(await rpc(crew, "site_view", { report })), IDENTITY, "field worker evidence");

  assert.doesNotMatch(JSON.stringify(await rpc(admin, "list", {})), IDENTITY, "administrator view");

  // The citizen keeps their own name.
  const mine = await db.query<{ result: { name: string; surname: string } }>(
    "select citizen_account($1,'{\"op\":\"read\"}') result",
    [residentId],
  );
  assert.equal(mine.rows[0]!.result.name, "Sunita");
});

test("a citizen's dispute note does not carry their name to the officer", async (t) => {
  const { db, rpc, login, citizen } = await fixture();
  t.after(() => db.close());
  const officer = await login("Mira");
  const residentId = await citizen("Sunita", "Deshmukh");
  const owner = digest(randomUUID());
  const { report } = await rpc(owner, "demo_intake", { ...filing, residentId, key: randomUUID() });
  await db.query("select set_config('nivaran.resolution',$1,false)", [report]);
  await db.query("update resolution_cases set note='Sunita Deshmukh says it still leaks' where report=$1", [report]);

  const inbox = JSON.stringify(await rpc(officer, "list", {}));
  assert.match(inbox, /says it still leaks/);
  assert.doesNotMatch(inbox, IDENTITY);
});

test("revealing a protected complaint shows the words without the citizen's name", async (t) => {
  const { db, rpc, citizen } = await fixture();
  t.after(() => db.close());
  const residentId = await citizen("Sunita", "Deshmukh");
  const { report } = await rpc(digest(randomUUID()), "demo_intake", {
    ...filing, residentId, protect: true, key: randomUUID(),
  });
  // A protected case keeps no private intake row; the saved case is the link to its citizen.
  await db.query("insert into citizen_cases(grievance_id,citizen_id) values($1,$2)", [report, residentId]);

  const revealed = await db.query<{ result: { complaint_text: string } }>(
    "select reveal_identity($1,'Needed to act on the report',null) result",
    [report],
  );
  assert.match(revealed.rows[0]!.result.complaint_text, /Broken water main/);
  assert.doesNotMatch(revealed.rows[0]!.result.complaint_text, IDENTITY);
});

test("server routes can clean a batch of texts, and unknown reports only lose contacts", async (t) => {
  const { db, rpc, citizen } = await fixture();
  t.after(() => db.close());
  const residentId = await citizen("Ram", "O'Brien (Jr.)");
  const { report } = await rpc(digest(randomUUID()), "demo_intake", { ...filing, residentId, key: randomUUID() });

  const cleaned = await db.query<{ result: string[] }>("select citizen_safe_texts($1) result", [
    JSON.stringify([
      { report, text: "Ram of Rampur, O'Brien (Jr.), रामनगर" },
      { report: "GRV-99999", text: "Ram 9876543210" },
      { report, text: null },
    ]),
  ]);
  const [own, unknown, empty] = cleaned.rows[0]!.result;

  const marathi = await citizen("सुनीता", "देशमुख");
  const second = await rpc(digest(randomUUID()), "demo_intake", { ...filing, residentId: marathi, key: randomUUID() });
  const words = await db.query<{ result: string }>("select citizen_safe_text($1,$2) result", [
    second.report,
    "मी सुनीता देशमुख. सुनीताबाई शेजारी राहतात।",
  ]);
  assert.equal(words.rows[0]!.result, "मी [NAME]. सुनीताबाई शेजारी राहतात।");
  assert.equal(own, "[NAME] of Rampur, [NAME], रामनगर");
  assert.equal(unknown, "Ram [REDACTED_PHONE]");
  assert.equal(empty, "");
});

test("the database masks the same contacts as the screen does, and the migration can run again", async (t) => {
  const { db, rpc, login } = await fixture();
  t.after(() => db.close());
  const clean = async (text: string) =>
    (await db.query<{ result: string }>("select citizen_safe_text(null,$1) result", [text])).rows[0]!.result;
  for (const secret of ["9876543210", "98765 43210", "+91-9876543210", "९८७६५४३२१०", "ravi@example.com", "1234 5678 9012"])
    assert.ok(!(await clean(`Water leak, call ${secret} today`)).includes(secret), secret);
  const plain = "GRV-00801 filed 2026-12-30, ward 12, leaking for 3 days near pole 4521";
  assert.equal(await clean(plain), plain);

  await db.exec(readFileSync("Database/supabase/migrations/202612310008_hide_citizen_identity.sql", "utf8"));
  assert.equal((await rpc(await login("Mira"), "list", {})).role, "officer");
});
