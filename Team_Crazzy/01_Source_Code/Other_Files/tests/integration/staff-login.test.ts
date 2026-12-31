import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

const PASSWORD = "river-stone-42";
type Answer = { role?: string; error?: string; member?: string; username?: string | null; accounts?: Account[] };
type Account = { id: string; person: string; username: string | null; role: string; manageable: boolean };

async function fixture() {
  const base = await resolutionFixture();
  const { db } = base;
  const id = (person: string) => base.members.find((m) => m.person === person)!.id;
  const give = (person: string, username: string, password = PASSWORD) =>
    db.query("select staff_set_password($1,$2,$3)", [id(person), username, password]);
  /** Signs in as the server route does: a fresh session token, stored only if the password is right. */
  async function login(username: string, password = PASSWORD, desk: string | null = null) {
    const session = digest(randomUUID());
    const { rows } = await db.query<{ r: Answer }>("select staff_password_login($1,$2,$3,$4) r", [username, password, desk, session]);
    return { ...rows[0]!.r, session };
  }
  async function account(session: string, input: Record<string, unknown>) {
    const { rows } = await db.query<{ r: Answer }>("select staff_account($1,$2) r", [session, JSON.stringify(input)]);
    return rows[0]!.r;
  }
  const desk = (session: string) => base.rpc(session, "list", { filter: "all", offset: 0, limit: 10, search: "" });
  return { ...base, id, give, login, account, desk };
}

test("each role signs in with a username and password and reaches its own desk", async (t) => {
  const { db, give, login, desk } = await fixture();
  t.after(() => db.close());
  for (const [person, username, role] of [
    ["Mira", "mira", "officer"], ["Lead D002", "lead-d002", "department"],
    ["Crew D002", "crew-d002", "worker"], ["Dev", "dev", "admin"],
  ] as const) {
    await give(person, username);
    const signed = await login(username.toUpperCase(), PASSWORD, role);
    assert.equal(signed.role, role);
    assert.equal((await desk(signed.session)).person, person);
  }
});

test("a wrong password, an unknown name or the wrong desk opens nothing", async (t) => {
  const { db, give, login, desk } = await fixture();
  t.after(() => db.close());
  await give("Crew D002", "crew-d002");
  for (const attempt of [
    await login("crew-d002", "not-the-password"),
    await login("nobody", PASSWORD),
    await login("crew-d002", "not-the-password", "officer"),
  ]) {
    assert.equal(attempt.error, "invalid");
    await assert.rejects(desk(attempt.session));
  }
  const elsewhere = await login("crew-d002", PASSWORD, "officer");
  assert.equal(elsewhere.error, "wrong_desk");
  await assert.rejects(desk(elsewhere.session));
  // A person with no password set cannot sign in with an empty or any other one.
  await db.query("update resolution_members set username='mira' where person='Mira'");
  assert.equal((await login("mira", "")).error, "invalid");
  assert.equal((await login("mira", PASSWORD)).error, "invalid");
});

test("five wrong passwords lock the account for a while", async (t) => {
  const { db, give, login } = await fixture();
  t.after(() => db.close());
  await give("Mira", "mira");
  for (let n = 1; n <= 4; n++) assert.equal((await login("mira", "wrong-password")).error, "invalid");
  assert.equal((await login("mira", "wrong-password")).error, "locked");
  assert.equal((await login("mira")).error, "locked", "even the right password waits");
  await db.query("update resolution_members set locked_until=now()-interval '1 second' where person='Mira'");
  assert.equal((await login("mira")).role, "officer");
  assert.equal((await login("mira", "wrong-password")).error, "invalid", "the count starts again");
});

test("switching an account off signs it out and keeps it out", async (t) => {
  const { db, give, login, desk, rpc, id } = await fixture();
  t.after(() => db.close());
  await give("Crew D002", "crew-d002");
  await give("Dev", "dev");
  const crew = await login("crew-d002");
  const admin = await login("dev");
  await rpc(admin.session, "admin", { action: "REVOKE", member: id("Crew D002"), key: randomUUID() });
  await assert.rejects(desk(crew.session));
  assert.equal((await login("crew-d002")).error, "invalid");
});

test("a person changes their own password and is signed out everywhere else", async (t) => {
  const { db, give, login, account, desk } = await fixture();
  t.after(() => db.close());
  await give("Mira", "mira");
  const here = await login("mira");
  const there = await login("mira");
  assert.equal((await account(here.session, { action: "mine" })).username, "mira");
  assert.equal((await account(here.session, { action: "change", current: "wrong-password", password: "new-harbour-77" })).error, "invalid");
  await assert.rejects(account(here.session, { action: "change", current: PASSWORD, password: "short" }));
  assert.deepEqual(await account(here.session, { action: "change", current: PASSWORD, password: "new-harbour-77" }), {});
  assert.equal((await desk(here.session)).person, "Mira");
  await assert.rejects(desk(there.session));
  assert.equal((await login("mira")).error, "invalid");
  assert.equal((await login("mira", "new-harbour-77")).role, "officer");
});

test("only the administrator manages accounts, and not protected ones", async (t) => {
  const { db, give, login, account, desk, id } = await fixture();
  t.after(() => db.close());
  await give("Dev", "dev");
  await give("Mira", "mira");
  const admin = await login("dev");
  const officer = await login("mira");
  for (const action of ["list", "create", "reset"])
    await assert.rejects(account(officer.session, { action, username: "x-y-z", password: PASSWORD, member: id("Crew D002") }));

  const made = await account(admin.session, {
    action: "create", person: "Ravi", username: "ravi", role: "worker", department: "D002", password: PASSWORD,
  });
  assert.ok(made.member);
  const ravi = await login("ravi");
  assert.equal(ravi.role, "worker");
  assert.equal((await account(admin.session, {
    action: "create", person: "Someone", username: "RAVI", role: "worker", department: "D002", password: PASSWORD,
  })).error, "taken");
  await assert.rejects(account(admin.session, {
    action: "create", person: "Boss", username: "boss", role: "admin", password: PASSWORD,
  }));

  assert.ok((await account(admin.session, { action: "reset", member: made.member, password: "fresh-lantern-9" })).member);
  await assert.rejects(desk(ravi.session));
  assert.equal((await login("ravi")).error, "invalid");
  assert.equal((await login("ravi", "fresh-lantern-9")).role, "worker");
  // An account that has no username yet gets one with its first password.
  assert.ok((await account(admin.session, {
    action: "reset", member: id("Crew D002"), username: "crew-d002", password: PASSWORD,
  })).member);
  assert.equal((await login("crew-d002")).role, "worker");

  for (const protectedPerson of ["Dev", "Asha", "Mira"])
    await assert.rejects(account(admin.session, { action: "reset", member: id(protectedPerson), password: PASSWORD }), protectedPerson);

  const { accounts } = await account(admin.session, { action: "list" });
  const listed = new Map(accounts!.map((a) => [a.person, a]));
  assert.equal(listed.get("Ravi")?.username, "ravi");
  assert.equal(listed.get("Ravi")?.manageable, true);
  assert.equal(listed.get("Mira")?.manageable, false);
  assert.doesNotMatch(JSON.stringify([accounts, await desk(admin.session)]), /\$2[aby]\$|password_hash|credential/);
});

test("the public keys cannot call the sign-in functions, and the migration can run again", async (t) => {
  const { db, give, login } = await fixture();
  t.after(() => db.close());
  const { rows } = await db.query<{ name: string; open: boolean }>(`select p.proname name,
      has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') open
    from pg_proc p where p.proname like 'staff\\_%' and p.proname ~ 'password|account'`);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.filter((r) => r.open), []);
  await db.exec(readFileSync("Database/supabase/migrations/202612310009_staff_password_login.sql", "utf8"));
  await give("Mira", "mira");
  assert.equal((await login("mira")).role, "officer");
});
