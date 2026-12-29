/** Burst pipe: road waits for the pipe, a bouncing task stops, the case stays open. */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Task {
  id: string;
  department: string;
  state: string;
  revision: number;
  ready: boolean;
  waitingFor: string[];
  senior: string | null;
  history: { action: string }[];
}

test("linked tasks, dependencies, hand-off loop and closure guard", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  await db.query(
    "insert into resolution_members(person,role,district,credential,clearance,level) values('Sunita','officer','Nanded',$1,true,'senior')",
    [digest("s".repeat(64))],
  );
  const senior = (await db.query<{ id: string }>("select id from resolution_members where person='Sunita'")).rows[0]!.id;
  codes[senior] = "s".repeat(64);
  members.push({ id: senior, person: "Sunita", role: "officer", department: null });

  const login = async (person: string) => {
    const member = members.find((m) => m.person === person)!;
    const session = digest(randomBytes(32).toString("hex"));
    await rpc(digest(codes[member.id]!), "login", { member: member.id, session });
    return session;
  };
  const officer = await login("Mira");
  const water = await login("Lead D002");
  const power = await login("Lead D005");
  const roads = await login("Lead D001");
  const boss = await login("Sunita");

  const task = async (auth: string, op: string, input: Record<string, unknown>) =>
    (await db.query<{ result: { id: string; state: string; tasks: Task[] } }>("select case_task($1,$2,$3) result", [auth, op, JSON.stringify(input)]))
      .rows[0]!.result;

  const owner = digest(randomUUID());
  const report = (
    await db.query<{ report: string }>("select create_intake($1,$2,$3)->>'grievance_id' report", [
      randomUUID(),
      digest(randomUUID()),
      JSON.stringify({ complaint_text: "Burst pipe damaged the road and a streetlight", language: "en-IN", receipt_hash: owner, normalized_taluka: "Nanded", normalized_locality: "Vazirabad", sensitive: false }),
    ])
  ).rows[0]!.report;
  await db.query("update grievances set category_id='C003', workflow_stage='REVIEW_PENDING', sensitive=false, identity_hiding=false where grievance_id=$1", [report]);
  await rpc(owner, "enroll", { report });

  const due = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const add = (department: string, title: string, days: number, after: string[] = [], key = randomUUID()) =>
    task(officer, "add", { report, department, title, due: due(days), after, key });
  const pipe = await add("D002", "Repair pipe", 2);
  const light = await add("D005", "Inspect streetlight", 2);
  const road = await add("D001", "Repair road", 5, [pipe.id]);
  await assert.rejects(add("D001", "Due before the pipe", 1, [pipe.id]));
  await assert.rejects(task(water, "add", { report, department: "D002", title: "Not an officer", due: due(2), key: randomUUID() }));

  const all = async () => (await task(officer, "list", { report })).tasks;
  const find = async (id: string) => (await all()).find((x) => x.id === id)!;
  const act = async (auth: string, id: string, action: string, extra: Record<string, unknown> = {}) =>
    task(auth, "act", { task: id, action, revision: (await find(id)).revision, ...extra });

  // Road waits; pipe and light start in parallel.
  assert.deepEqual((await find(road.id)).waitingFor, ["Repair pipe"]);
  await assert.rejects(act(roads, road.id, "START"));
  await assert.rejects(act(roads, pipe.id, "START"), "another department's task");
  await act(water, pipe.id, "START");
  assert.equal((await find(light.id)).ready, true);

  // The case cannot be closed while a required task is open.
  await assert.rejects(db.query("update resolution_cases set stage='CLOSED' where report=$1", [report]), /Required department tasks/);
  await assert.rejects(db.query("update grievances set status='Resolved' where grievance_id=$1", [report]), /Required department tasks/);

  // An unchanged task goes A → B → A and stops with the senior officer.
  await act(power, light.id, "TRANSFER", { department: "D001", note: "Pole is on the road" });
  assert.equal((await act(roads, light.id, "TRANSFER", { department: "D005", note: "Electrical fault" })).state, "FROZEN");
  const stopped = await find(light.id);
  assert.equal(stopped.department, "D001");
  assert.equal(stopped.senior, "Sunita");
  assert.deepEqual(stopped.history.map((h) => h.action), ["ADDED", "TRANSFERRED", "LOOP_STOPPED"]);
  await assert.rejects(act(roads, light.id, "START"));
  await assert.rejects(act(officer, light.id, "RESOLVE", { department: "D005", note: "Duty officer cannot" }));
  await act(boss, light.id, "RESOLVE", { department: "D005", note: "Electricity owns the pole" });
  assert.equal((await find(light.id)).state, "OPEN");

  // Work between hand-offs is not a loop.
  await act(power, light.id, "NOTE", { note: "Isolated the supply" });
  await act(power, light.id, "TRANSFER", { department: "D001", note: "Base needs concrete" });
  await act(roads, light.id, "NOTE", { note: "Base cast" });
  assert.equal((await act(roads, light.id, "TRANSFER", { department: "D005", note: "Ready to energise" })).state, "OPEN");

  await act(water, pipe.id, "DONE", { note: "Joint replaced" });
  assert.equal((await find(road.id)).ready, true);
  for (const [auth, id] of [[power, light.id], [roads, road.id]] as const) {
    await act(auth, id, "START");
    await act(auth, id, "DONE", { note: "Completed" });
  }
  await db.query("update resolution_cases set stage='CLOSED' where report=$1", [report]);
});
