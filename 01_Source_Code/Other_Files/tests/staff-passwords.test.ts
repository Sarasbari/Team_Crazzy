import assert from "node:assert/strict";
import test from "node:test";
import { issueLogins, matchAccounts, usernameFor, type StaffAccount } from "../scripts/lib/staff-logins";

const accounts: StaffAccount[] = [
  { member: "1", person: "Mira", role: "officer" },
  { member: "2", person: "Lead D002", role: "department" },
];

function fake(existing: string[] = [], file = "") {
  const set: { member: string; username: string; password: string }[] = [];
  const saved = { file };
  return {
    set,
    saved,
    deps: {
      withPassword: async () => new Set(existing),
      setPassword: async (member: string, username: string, password: string) => void set.push({ member, username, password }),
      read: () => saved.file,
      write: (text: string) => void (saved.file = text),
    },
  };
}

test("a username is the person's name in plain lower case", () => {
  assert.equal(usernameFor("Mira"), "mira");
  assert.equal(usernameFor("Lead D002"), "lead-d002");
});

test("accounts are found in this database by name and role, whatever ids the key file holds", () => {
  const live = [
    { id: "live-1", person: "Mira", role: "officer" },
    { id: "live-2", person: "Lead D002", role: "department" },
    { id: "live-3", person: "Supervisor", role: "officer" },
  ];
  assert.deepEqual(matchAccounts([{ person: "Lead D002", role: "department" }, { person: "Mira", role: "officer" }], live), [
    { member: "live-2", person: "Lead D002", role: "department" },
    { member: "live-1", person: "Mira", role: "officer" },
  ]);
  assert.throws(() => matchAccounts([{ person: "Mira", role: "admin" }], live), /Mira/);
  assert.throws(() => matchAccounts([{ person: "Mira", role: "officer" }], [...live, { ...live[0]!, id: "live-4" }]), /Mira/);
});

test("a head with several departments is one account: the row that holds the sign-in", () => {
  const rows = [
    { id: "extra", person: "Lead D002", role: "department", active: true, login: false },
    { id: "main", person: "Lead D002", role: "department", active: false, login: true },
  ];
  assert.deepEqual(matchAccounts([{ person: "Lead D002", role: "department" }], rows), [
    { member: "main", person: "Lead D002", role: "department" },
  ]);
  // Without a sign-in anywhere there is still nothing to tell two rows apart.
  assert.throws(() => matchAccounts([{ person: "Lead D002", role: "department" }],
    rows.map((r) => ({ ...r, active: true, login: false }))), /Lead D002/);
  assert.throws(() => matchAccounts([{ person: "Lead D002", role: "department" }],
    [{ ...rows[0]!, active: false }]), /Lead D002/);
});

test("every account without a password gets its own, saved beside its username", async () => {
  const run = fake();
  const made = await issueLogins(accounts, [], run.deps);
  assert.deepEqual(made, ["mira", "lead-d002"]);
  assert.equal(new Set(run.set.map((s) => s.password)).size, 2);
  for (const s of run.set) {
    assert.ok(s.password.length >= 12);
    assert.ok(run.saved.file.includes(`${s.username}\t${s.password}\t`));
  }
});

test("a password that exists is kept unless that person is named", async () => {
  const first = fake();
  await issueLogins(accounts, [], first.deps);
  const kept = fake(["1", "2"], first.saved.file);
  assert.deepEqual(await issueLogins(accounts, [], kept.deps), []);
  assert.equal(kept.saved.file, first.saved.file);

  const again = fake(["1", "2"], first.saved.file);
  assert.deepEqual(await issueLogins(accounts, ["mira"], again.deps), ["mira"]);
  assert.ok(again.saved.file.includes(`mira\t${again.set[0]!.password}\t`));
  assert.ok(again.saved.file.includes(`lead-d002\t${first.set[1]!.password}\t`), "others stay in the file");
  await assert.rejects(issueLogins(accounts, ["nobody"], again.deps), /nobody/);
});

test("what was already set is still saved when a later account fails", async () => {
  const run = fake();
  const deps = {
    ...run.deps,
    setPassword: async (member: string, username: string, password: string) => {
      if (member === "2") throw new Error("database refused");
      await run.deps.setPassword(member, username, password);
    },
  };
  await assert.rejects(issueLogins(accounts, [], deps), /database refused/);
  assert.ok(run.saved.file.includes("mira\t"));
});
