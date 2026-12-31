/** A believable repair completes; a reused or far-away photo waits for a human reason. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Finding {
  code: string;
  level: string;
}
interface View {
  doubtful: boolean;
  photos: { id: string; kind: string; findings: Finding[] }[];
  decision: { reason: string; reviewer: string } | null;
}

/** 64-bit fingerprints built from a byte, so their distances are obvious. */
const print = (byte: number) => byte.toString(2).padStart(8, "0").repeat(8);

test("repair photo checks and the review hold", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  const login = async (person: string) => {
    const id = members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  };
  const officer = await login("Mira");
  const lead = await login("Lead D002");
  const crew = await login("Crew D002");
  const worker = members.find((m) => m.person === "Crew D002")!.id;
  const taken = new Date(Date.now() + 60_000).toISOString();
  const good = (byte: number) => ({ fingerprint: print(byte), windows: [], latitude: 19.14, longitude: 77.31, locationSource: "photo", taken });

  async function startWork() {
    const owner = digest(randomUUID());
    const residentId = randomUUID();
    const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
    await db.query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);
    const { report } = await rpc(owner, "demo_intake", {
      residentId,
      key: randomUUID(),
      category: "C003",
      description: "Broken water main near east gate",
      siteProof: { consent: true, latitude: 19.14, longitude: 77.31, source: "device", photo: "citizen", checksum: "citizen-file" },
    });
    const act = async (auth: string, action: string, params: Record<string, unknown> = {}) => {
      const { revision } = await rpc(owner, "track", { report });
      const input = { report, key: randomUUID(), revision, action, note: "Pipe repair inspected at site", ...params };
      if (action !== "PHOTO") return rpc(auth, "command", input);
      return db.query("select resolution_photo($1,$2)", [auth, JSON.stringify(input)]);
    };
    await act(officer, "ASSIGN", { department: "D002" });
    await act(lead, "ACCEPT");
    await act(lead, "ALLOCATE", { worker });
    await act(crew, "START");
    const photo = (kind: string, checksum: string, evidence: Record<string, unknown>) =>
      act(crew, "PHOTO", { kind, image: checksum, checksum, evidence });
    return { report: String(report), act, photo };
  }
  const check = async (auth: string, op: string, input: Record<string, unknown>) =>
    (await db.query<{ result: View }>("select evidence_check($1,$2,$3) result", [auth, op, JSON.stringify(input)])).rows[0]!.result;
  const codesOf = (view: View, kind: string) => view.photos.find((p) => p.kind === kind)!.findings.map((f) => f.code);

  // A believable repair: new pictures, right place, taken after the complaint.
  const first = await startWork();
  await first.photo("before", "file-1", good(0b00001111));
  await first.photo("after", "file-2", good(0b01010101));
  await first.act(crew, "SUBMIT");
  const clean = await check(officer, "view", { report: first.report });
  assert.equal(clean.doubtful, false);
  assert.deepEqual(codesOf(clean, "after"), ["NO_COPY_FOUND", "LOCATION_MATCH", "TIME_AFTER_COMPLAINT"]);
  await first.act(officer, "VERIFY");

  // The same "after" file again, from far away, and a before photo with nothing attached.
  const second = await startWork();
  await second.photo("before", "file-3", { fingerprint: print(0b00110011), windows: [] });
  await second.photo("after", "file-2", { ...good(0b01010101), latitude: 19.2 });
  await second.act(crew, "SUBMIT");
  const doubt = await check(officer, "view", { report: second.report });
  assert.equal(doubt.doubtful, true);
  assert.ok(codesOf(doubt, "after").includes("REUSED_OTHER_CASE"));
  assert.ok(codesOf(doubt, "after").includes("LOCATION_FAR"));
  assert.ok(codesOf(doubt, "before").includes("LOCATION_MISSING"));
  assert.ok(codesOf(doubt, "before").includes("TIME_MISSING"));
  await assert.rejects(second.act(officer, "VERIFY"), /Doubtful repair evidence/);
  await assert.rejects(check(crew, "view", { report: second.report }), { code: "42501" });
  await assert.rejects(check(lead, "accept", { report: second.report, reason: "Looks fine to me" }), { code: "42501" });
  await assert.rejects(check(officer, "accept", { report: second.report, reason: "ok" }));
  await check(officer, "accept", { report: second.report, reason: "Visited the site and saw the repair" });
  assert.equal((await check(officer, "view", { report: second.report })).decision?.reviewer, "Mira");
  await second.act(officer, "VERIFY");

  // A cut-out of an earlier picture, and the citizen's own photo.
  const third = await startWork();
  await third.photo("before", "citizen-file", good(0b11100011));
  await third.photo("after", "file-4", { ...good(0b10010110), windows: [print(0b00001111)] });
  await third.act(crew, "SUBMIT");
  const cut = await check(officer, "view", { report: third.report });
  assert.ok(codesOf(cut, "before").includes("SAME_AS_CITIZEN_PHOTO"));
  assert.ok(codesOf(cut, "after").includes("CROPPED_COPY"));

  // The officer can ask for more evidence instead; an AI doubt counts like any other.
  await third.act(officer, "REWORK");
  const fourth = await startWork();
  await fourth.photo("before", "file-5", good(0b11001001));
  await fourth.photo("after", "file-6", good(0b00111100));
  await fourth.act(crew, "SUBMIT");
  const ids = (await check(officer, "view", { report: fourth.report })).photos.map((p) => p.id);
  await check(officer, "ai", { report: fourth.report, proofs: ids, findings: [{ code: "AI_NO_CHANGE", level: "suspicious" }], summary: "Unchanged" });
  await assert.rejects(fourth.act(officer, "VERIFY"), /Doubtful repair evidence/);
});
