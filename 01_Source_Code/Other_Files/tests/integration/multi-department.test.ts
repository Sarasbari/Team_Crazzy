import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

const PASSWORD = "river-stone-42";
const MIGRATION = "Database/supabase/migrations/202612310014_multi_department.sql";
type Account = { id: string; person: string; username: string | null; role: string; departments: string[]; manageable: boolean };
type Answer = { role?: string; error?: string; member?: string; username?: string | null; accounts?: Account[] };

/** A department head (Lead D002) and an administrator (Dev), both with sign-ins. */
async function fixture() {
  const base = await resolutionFixture();
  const { db } = base;
  const id = (person: string) => base.members.find((m) => m.person === person)!.id;
  const give = (person: string, username: string) =>
    db.query("select staff_set_password($1,$2,$3)", [id(person), username, PASSWORD]);
  async function login(username: string, desk: string | null = null, password = PASSWORD) {
    const session = digest(randomUUID());
    const { rows } = await db.query<{ r: Answer }>("select staff_password_login($1,$2,$3,$4) r", [username, password, desk, session]);
    return { ...rows[0]!.r, session };
  }
  async function account(session: string, input: Record<string, unknown>) {
    const { rows } = await db.query<{ r: Answer }>("select staff_account($1,$2) r", [session, JSON.stringify(input)]);
    return rows[0]!.r;
  }
  const desk = (session: string) => base.rpc(session, "list", { filter: "all", offset: 0, limit: 10, search: "" });
  /** The row of one person in one department, if there is one. */
  async function row(person: string, department: string) {
    const { rows } = await db.query<{ id: string; active: boolean }>(
      "select id,active from resolution_members where person=$1 and role='department' and department=$2", [person, department]);
    return rows[0];
  }
  const move = async (session: string, member: string) => { await db.query("select staff_switch($1,$2)", [session, member]); };
  await give("Dev", "dev");
  await give("Lead D002", "lead-d002");
  const admin = await login("dev");
  const set = (departments: string[], member = id("Lead D002")) =>
    account(admin.session, { action: "departments", member, departments });
  const entry = async (person: string) =>
    (await account(admin.session, { action: "list" })).accounts!.filter((a) => a.person === person);
  return { ...base, id, give, login, account, desk, row, move, admin, set, entry };
}

test("an administrator gives a head a second department and the head moves between them", async (t) => {
  const { db, login, desk, row, move, set, entry } = await fixture();
  t.after(() => db.close());
  assert.ok((await set(["D002", "D003"])).member);

  const listed = await entry("Lead D002");
  assert.equal(listed.length, 1, "one person, one account");
  assert.deepEqual(listed[0]!.departments, ["D002", "D003"]);
  assert.equal(listed[0]!.username, "lead-d002");
  assert.equal(listed[0]!.manageable, true);

  const head = await login("lead-d002", "department");
  assert.equal((await desk(head.session)).department, "D002");
  await move(head.session, (await row("Lead D002", "D003"))!.id);
  assert.equal((await desk(head.session)).department, "D003");
  await move(head.session, (await row("Lead D002", "D002"))!.id);
  assert.equal((await desk(head.session)).department, "D002");
});

test("a head can move only to their own current departments", async (t) => {
  const { db, id, give, login, desk, row, move, set } = await fixture();
  t.after(() => db.close());
  await set(["D002", "D003"]);
  const second = (await row("Lead D002", "D003"))!.id;
  const head = await login("lead-d002", "department");

  for (const other of ["Lead D003", "Crew D002", "Mira", "Dev"])
    await assert.rejects(move(head.session, id(other)), other);
  await assert.rejects(move(digest("no session"), second));
  await set(["D002"]);
  await assert.rejects(move(head.session, second), "a removed department");
  assert.equal((await desk(head.session)).department, "D002");

  // Only department heads move; a worker's session stays where it is.
  await give("Crew D002", "crew-d002");
  const crew = await login("crew-d002");
  await assert.rejects(move(crew.session, id("Crew D002")));
});

test("only the administrator sets departments, and only for an ordinary head with a sign-in", async (t) => {
  const { db, id, give, login, account, admin, set } = await fixture();
  t.after(() => db.close());
  const head = await login("lead-d002");
  await assert.rejects(account(head.session, { action: "departments", member: id("Lead D002"), departments: ["D002", "D003"] }));

  // D004 heads hold sensitive-case clearance, so the screen may not touch them.
  await give("Lead D004", "lead-d004");
  await give("Crew D002", "crew-d002");
  await give("Mira", "mira");
  for (const person of ["Lead D004", "Crew D002", "Mira", "Dev", "Lead D005"])
    await assert.rejects(set(["D002", "D003"], id(person)), person);
  await assert.rejects(set([]), "a head keeps at least one department");
  await assert.rejects(set(["D002", "D999"]), "an unknown department");
  await assert.rejects(account(admin.session, { action: "departments", member: id("Lead D002") }));
});

test("removing the first department keeps the sign-in, and adding it again restores it", async (t) => {
  const { db, id, login, desk, row, set, entry } = await fixture();
  t.after(() => db.close());
  await set(["D002", "D003"]);
  const before = await login("lead-d002");

  await set(["D003"]);
  await assert.rejects(desk(before.session), "the removed department's session ends");
  const after = await login("lead-d002", "department");
  assert.equal((await desk(after.session)).department, "D003");
  assert.deepEqual((await entry("Lead D002"))[0]!.departments, ["D003"]);
  assert.equal((await row("Lead D002", "D002"))!.active, false, "history keeps the row");

  await set(["D002", "D003"]);
  assert.equal((await row("Lead D002", "D002"))!.id, id("Lead D002"));
  assert.equal((await desk((await login("lead-d002")).session)).department, "D002");
});

test("an added department expires when the account does", async (t) => {
  const { db, set } = await fixture();
  t.after(() => db.close());
  await db.query("update resolution_members set valid_until=now()+interval '7 days' where person='Lead D002'");
  await set(["D002", "D003"]);
  const { rows } = await db.query<{ n: number }>(
    "select count(distinct valid_until)::int n from resolution_members where person='Lead D002'");
  assert.equal(rows[0]!.n, 1);
});

test("the username and password belong to the person, whichever department is open", async (t) => {
  const { db, login, account, desk, row, move, set } = await fixture();
  t.after(() => db.close());
  await set(["D002", "D003"]);
  const here = await login("lead-d002");
  const there = await login("lead-d002");
  await move(here.session, (await row("Lead D002", "D003"))!.id);

  assert.equal((await account(here.session, { action: "mine" })).username, "lead-d002");
  assert.equal((await account(here.session, { action: "change", current: "wrong-password", password: "new-harbour-77" })).error, "invalid");
  assert.deepEqual(await account(here.session, { action: "change", current: PASSWORD, password: "new-harbour-77" }), {});
  assert.equal((await desk(here.session)).department, "D003");
  await assert.rejects(desk(there.session));
  assert.equal((await login("lead-d002", null, "new-harbour-77")).role, "department");
});

test("a password reset signs the head out of every department", async (t) => {
  const { db, login, account, desk, row, move, admin, set } = await fixture();
  t.after(() => db.close());
  await set(["D002", "D003"]);
  const second = (await row("Lead D002", "D003"))!.id;
  const first = await login("lead-d002");
  const other = await login("lead-d002");
  await move(other.session, second);

  // Naming any of the person's departments resets the one sign-in they have.
  await account(admin.session, { action: "reset", member: second, username: "second-login", password: "fresh-lantern-9" });
  await assert.rejects(desk(first.session));
  await assert.rejects(desk(other.session));
  assert.equal((await login("lead-d002", null, "fresh-lantern-9")).error, "invalid", "the reset renamed the one login");
  assert.equal((await login("second-login", null, "fresh-lantern-9")).role, "department");
  const { rows } = await db.query("select 1 from resolution_members where person='Lead D002' and password_hash is not null");
  assert.equal(rows.length, 1);
});

test("a new head can be given several departments at once", async (t) => {
  const { db, login, account, desk, admin, entry } = await fixture();
  t.after(() => db.close());
  await account(admin.session, {
    action: "create", person: "Meera Joshi", username: "meera", role: "department", departments: ["D005", "D003"], password: PASSWORD,
  });
  const listed = await entry("Meera Joshi");
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0]!.departments, ["D003", "D005"]);
  assert.equal((await desk((await login("meera", "department")).session)).person, "Meera Joshi");
  await assert.rejects(account(admin.session, {
    action: "create", person: "No Unit", username: "nounit", role: "department", departments: [], password: PASSWORD,
  }));
});

test("the public keys cannot call the new functions, and the migration can run again", async (t) => {
  const { db, login, set } = await fixture();
  t.after(() => db.close());
  const { rows } = await db.query<{ name: string; open: boolean }>(`select p.proname name,
      has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') open
    from pg_proc p where p.proname in ('staff_switch','staff_login_row','staff_end_sessions','staff_give_departments',
      'staff_account','staff_password_login')`);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.filter((r) => r.open), []);
  await db.exec(readFileSync(MIGRATION, "utf8"));
  await set(["D002", "D003"]);
  assert.equal((await login("lead-d002")).role, "department");
});
