import test from "node:test";
import assert from "node:assert/strict";
import { seededCity } from "../../scripts/seed-city";
import { digest } from "../../../Backend/lib/auth/receipt";

type CaseRow = {
  report: string;
  protected?: boolean;
  department?: string | null;
  description?: string | null;
  location?: string | null;
  note?: string | null;
  proof?: string | null;
  photos?: unknown;
};

type Desk = {
  role: string;
  person: string;
  department: string | null;
  total: number;
  cases: CaseRow[];
  audit?: unknown;
  policy: { hours: number; version: number; proposed: number | null };
  trainingPeople?: string[];
};

function expectDenied(error: unknown) {
  return (error as { code?: string }).code === "42501";
}

test("Portal training sessions stay inside each role and persona scope", async () => {
  const city = await seededCity();
  const list = async (token: string, limit = 100) =>
    (await city.rpc(digest(token), "list", {
      filter: "all",
      offset: 0,
      limit,
      search: "",
    })) as Desk;
  try {
    const officer = await list(city.sessions.get("officer")!);
    assert.equal(officer.role, "officer");
    assert.equal(officer.person, "Mira");
    assert.equal(officer.total, 800);
    const officerProtected = officer.cases.find((row) => row.protected);
    assert.ok(officerProtected, "officer clearance should include a protected case");

    const inspector = await list(await city.sessionFor("officer", "Inspector"));
    assert.equal(inspector.role, "officer");
    assert.equal(inspector.person, "Inspector");
    assert.ok(inspector.total < officer.total);
    assert.ok(inspector.cases.every((row) => !row.protected));

    const department = await list(await city.sessionFor("department", "Lead D003"));
    assert.equal(department.role, "department");
    assert.equal(department.person, "Lead D003");
    assert.equal(department.department, "D003");
    assert.ok(department.total > 0);
    assert.ok(department.cases.every((row) => row.department === "D003" && !row.protected));

    const worker = await list(await city.sessionFor("worker", "Crew D003"));
    assert.equal(worker.role, "worker");
    assert.equal(worker.person, "Crew D003");
    assert.equal(worker.department, "D003");
    assert.ok(worker.total > 0);
    assert.ok(worker.cases.every((row) => row.department === "D003" && !row.protected));

    const asha = await list(await city.sessionFor("admin", "Asha"));
    assert.equal(asha.role, "admin");
    assert.equal(asha.person, "Asha");
    assert.equal(asha.total, 800);
    assert.ok(asha.cases.every((row) => row.description == null));
    assert.ok(asha.cases.every((row) => row.location == null));
    assert.ok(asha.cases.every((row) => row.note == null));
    assert.ok(asha.cases.every((row) => row.proof == null));
    assert.ok(asha.cases.every((row) => row.photos == null));

    for (const [role, person] of [
      ["officer", "Crew D002"],
      ["officer", "Dev"],
      ["department", "Mira"],
      ["department", "Lead D999"],
      ["worker", "Lead D002"],
      ["worker", "Inspector"],
      ["admin", "Mira"],
      ["admin", "Nobody"],
    ] as const) {
      await assert.rejects(city.sessionFor(role, person), /Unknown training member/);
    }
  } finally {
    await city.db.close();
  }
});

test("Resolution operations enforce role boundaries, two-person policy approval and admin redaction", async () => {
  const city = await seededCity();
  const call = (token: string, op: string, input: Record<string, unknown>) =>
    city.rpc(digest(token), op, input);
  const list = async (token: string, limit = 100) =>
    (await city.rpc(digest(token), "list", {
      filter: "all",
      offset: 0,
      limit,
      search: "",
    })) as Desk;
  try {
    const sessions = Object.fromEntries(
      ["officer", "department", "worker", "admin"].map((role) => [
        role,
        city.sessions.get(role)!,
      ]),
    ) as Record<"officer" | "department" | "worker" | "admin", string>;
    const outcomesInput = {
      from: "2020-01-01",
      to: "2030-12-31",
      source: "SYNTHETIC_DEMO",
    };

    for (const role of ["officer", "department", "worker"] as const) {
      await assert.rejects(call(sessions[role], "outcomes", outcomesInput), expectDenied);
      await assert.rejects(
        call(sessions[role], "admin", { action: "PROPOSE", hours: 48 }),
        expectDenied,
      );
    }
    const outcomes = (await call(sessions.admin, "outcomes", outcomesInput)) as {
      reports?: number;
      breakdown?: unknown[];
    };
    assert.equal(typeof outcomes.reports, "number");
    assert.ok(Array.isArray(outcomes.breakdown));

    for (const role of ["officer", "department", "worker"] as const) {
      assert.ok(Array.isArray(await call(sessions[role], "tasks", {})));
    }
    await assert.rejects(call(sessions.admin, "tasks", {}), expectDenied);

    const dev = await list(sessions.admin);
    assert.ok(Array.isArray(dev.audit));
    assert.ok(dev.cases.every((row) => row.description == null));
    assert.ok(dev.cases.every((row) => row.location == null));

    await call(sessions.admin, "admin", { action: "PROPOSE", hours: 48 });
    assert.equal((await list(sessions.admin)).policy.proposed, 48);
    await assert.rejects(
      call(sessions.admin, "admin", { action: "PUBLISH", hours: 48 }),
      (error: unknown) => (error as { code?: string }).code === "23514",
    );
    const asha = await city.sessionFor("admin", "Asha");
    await call(asha, "admin", { action: "PUBLISH", hours: 48 });
    const published = await list(sessions.admin);
    assert.equal(published.policy.hours, 48);
    assert.equal(published.policy.version, 2);
    assert.equal(published.policy.proposed, null);

    const officer = await list(sessions.officer);
    const protectedCase = officer.cases.find((row) => row.protected);
    assert.ok(protectedCase);
    await assert.rejects(
      call(sessions.worker, "outcomes", outcomesInput),
      expectDenied,
    );
  } finally {
    await city.db.close();
  }
});
