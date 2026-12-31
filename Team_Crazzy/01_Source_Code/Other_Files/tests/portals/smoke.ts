/**
 * Live smoke test for the five Paper City role portals.
 *
 * Start the portals (`npm run dev`, or the QA launcher on 3600-3604) and run:
 *
 *   npm run test:portals:smoke
 *   PORTAL_BASE=3600 npm run test:portals:smoke
 *
 * The smoke test is read-only: it verifies role pages, injected training
 * sessions, persona scoping, permitted reads, and cross-role/Origin/Host
 * rejections without creating reports or calling external providers.
 */

import assert from "node:assert/strict";
import {
  detectPortalBase,
  portalOrigin,
  portalPort,
  PORTAL_ROLES,
  requestPortal,
  type PortalRequestOptions,
  type PortalResponse,
  type PortalRole,
} from "./config";

type CitizenCase = {
  id: string;
  secret: string;
  stage: string;
  title: string;
  category: string;
  department: string | null;
};

type CaseRow = {
  report: string;
  stage: string;
  department: string | null;
  protected: boolean;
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
  district: string;
  total: number;
  cases: CaseRow[];
  trainingPeople?: string[];
  policy?: { hours: number; version: number; proposed: number | null };
};

type CheckResult = { name: string; error?: unknown };

function status(res: PortalResponse, expected: number, label: string) {
  assert.equal(
    res.status,
    expected,
    `${label}: expected HTTP ${expected}, got ${res.status} (${res.text.slice(0, 160)})`,
  );
}

function json<T>(res: PortalResponse, label: string): T {
  assert.ok(
    String(res.headers["content-type"] ?? "").includes("application/json"),
    `${label}: expected JSON content-type, got ${res.headers["content-type"]}`,
  );
  try {
    return res.json<T>();
  } catch {
    throw new Error(`${label}: response was not valid JSON (${res.text.slice(0, 160)})`);
  }
}

const STAFF_EXPECTED: Record<
  Exclude<PortalRole, "citizen">,
  { person: string; total: number; trainingIncludes: string[] }
> = {
  officer: { person: "Mira", total: 800, trainingIncludes: ["Mira", "Inspector"] },
  department: { person: "Lead D002", total: 79, trainingIncludes: ["Lead D003"] },
  worker: { person: "Crew D002", total: 10, trainingIncludes: ["Crew D003", "Relief D003"] },
  admin: { person: "Dev", total: 800, trainingIncludes: ["Dev", "Asha"] },
};

const LIST_BODY = { op: "list", filter: "all", offset: 0, limit: 10, search: "" };

async function main() {
  const { base, source } = await detectPortalBase();
  const results: CheckResult[] = [];
  let skipped = 0;
  let passed = 0;

  const call = (role: PortalRole, path: string, options?: PortalRequestOptions) =>
    requestPortal(portalPort(base, role), path, options);
  const postJson = (
    role: PortalRole,
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    call(role, path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const origin = (role: PortalRole) => portalOrigin(base, role);

  async function step(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed += 1;
      console.log(`  ok   ${name}`);
    } catch (error) {
      results.push({ name, error });
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  FAIL ${name}`);
      console.log(`       ${message.split("\n")[0]}`);
    }
  }
  function skip(name: string, reason: string) {
    skipped += 1;
    console.log(`  skip ${name} (${reason})`);
  }

  console.log(`Paper City portal smoke test · base ${base} (${source})`);

  let citizenCases: CitizenCase[] = [];
  let speechEnabled = false;
  const desks: Partial<Record<PortalRole, Desk>> = {};
  const roots: Partial<Record<PortalRole, PortalResponse>> = {};

  console.log("\nPortals and static PWA routes");
  for (const role of PORTAL_ROLES) {
    await step(`${role} root renders`, async () => {
      const res = await call(role, "/");
      roots[role] = res;
      status(res, 200, `${role} /`);
      assert.match(
        String(res.headers["content-type"] ?? ""),
        /text\/html/,
        `${role} / did not return HTML`,
      );
      assert.ok(res.text.length > 5000, `${role} / returned only ${res.text.length} bytes`);
      assert.ok(res.text.includes("Nivaran"), `${role} / is not the NivaranOS shell`);
      assert.equal(res.headers["x-frame-options"], "DENY");
      assert.equal(res.headers["x-content-type-options"], "nosniff");
      assert.match(String(res.headers["cache-control"] ?? ""), /private, no-store/);
      if (role === "citizen") {
        assert.ok(res.text.includes("My Cases"), "citizen root is missing the casebook entry");
      } else {
        assert.ok(res.text.includes("pc-staff"), `${role} root is not the staff desk`);
        assert.ok(res.text.includes("rv-shell"), `${role} root is missing the resolution shell`);
      }
    });
    await step(`${role} /icon is served`, async () => {
      const res = await call(role, "/icon");
      status(res, 200, `${role} /icon`);
      assert.match(String(res.headers["content-type"] ?? ""), /^image\//);
      assert.ok(res.body.length > 100);
    });
  }

  for (const role of ["officer", "department", "worker", "admin"] as const) {
    await step(`${role} / maps to the staff desk`, async () => {
      const res = await call(role, "/resolution");
      status(res, 200, `${role} /resolution`);
      assert.ok(res.text.includes("pc-staff"), `${role} /resolution is not the staff desk`);
      assert.ok(res.text.includes("rv-shell"), `${role} /resolution is missing the resolution shell`);
    });
    await step(`${role} cannot open citizen casebook paths`, async () => {
      status(await call(role, "/my-cases"), 404, `${role} /my-cases`);
      status(await call(role, "/my-cases/GRV-00016"), 404, `${role} /my-cases/GRV-00016`);
    });
    await step(`${role} cannot read citizen training endpoints`, async () => {
      status(await call(role, "/training/cases"), 403, `${role} /training/cases`);
      status(await call(role, "/training/news"), 403, `${role} /training/news`);
    });
  }

  await step("citizen /my-cases renders the casebook", async () => {
    const res = await call("citizen", "/my-cases");
    status(res, 200, "citizen /my-cases");
    assert.ok(res.text.includes("pc-book"));
    assert.ok(res.text.includes("My Cases"));
  });
  await step("citizen /my-cases/:id renders a seeded receipt", async () => {
    const res = await call("citizen", "/my-cases/GRV-00016");
    status(res, 200, "citizen /my-cases/GRV-00016");
    assert.ok(res.text.includes("GRV-00016"));
    assert.ok(res.text.includes("pc-book"));
  });
  await step("citizen /my-cases rejects malformed IDs", async () => {
    status(await call("citizen", "/my-cases/not-a-case"), 404, "citizen malformed case");
  });
  await step("citizen cannot open staff resolution path", async () => {
    status(await call("citizen", "/resolution"), 404, "citizen /resolution");
  });

  console.log("\nCitizen training and receipt routes");
  await step("citizen /training/news returns aggregate-only department snapshots", async () => {
    const res = await call("citizen", "/training/news");
    status(res, 200, "citizen /training/news");
    const edition = json<{ id: string; total: number }[]>(res, "news");
    assert.ok(Array.isArray(edition) && edition.length > 0);
    assert.equal(edition.find((row) => row.id === "D002")?.total, 84);
    assert.doesNotMatch(JSON.stringify(edition), /GRV-|complaint_text|locality|receipt/i);
  });
  await step("citizen /training/cases returns the 12 seeded receipts", async () => {
    const res = await call("citizen", "/training/cases");
    status(res, 200, "citizen /training/cases");
    citizenCases = json<CitizenCase[]>(res, "cases");
    assert.equal(citizenCases.length, 12);
    for (const row of citizenCases) {
      assert.match(row.id, /^GRV-\d+$/);
      assert.match(row.secret, /^[a-f0-9]{64}$/);
      assert.equal(typeof row.stage, "string");
      assert.equal(typeof row.title, "string");
    }
  });
  await step("citizen /training/features exposes the speech capability flag", async () => {
    const res = await call("citizen", "/training/features");
    status(res, 200, "citizen /training/features");
    const features = json<{ speech: boolean }>(res, "features");
    assert.equal(typeof features.speech, "boolean");
    speechEnabled = features.speech;
  });
  await step("citizen can track a receipt with its private code", async () => {
    assert.ok(citizenCases.length >= 2, "citizen cases were not loaded");
    const first = citizenCases[0]!;
    const res = await postJson(
      "citizen",
      "/api/v1/resolution",
      { op: "track", report: first.id },
      { "x-receipt-token": first.secret },
    );
    status(res, 200, "citizen track");
    const tracked = json<{ report: string; stage: string; due?: string }>(res, "track");
    assert.equal(tracked.report, first.id);
    assert.equal(typeof tracked.stage, "string");
  });
  await step("citizen cannot track another recipient's report", async () => {
    assert.ok(citizenCases.length >= 2, "citizen cases were not loaded");
    const [first, second] = citizenCases;
    status(
      await postJson(
        "citizen",
        "/api/v1/resolution",
        { op: "track", report: second!.id },
        { "x-receipt-token": first!.secret },
      ),
      403,
      "cross-receipt track",
    );
  });
  await step("citizen tracking without a private code is rejected", async () => {
    assert.ok(citizenCases.length >= 1, "citizen cases were not loaded");
    status(
      await postJson("citizen", "/api/v1/resolution", {
        op: "track",
        report: citizenCases[0]!.id,
      }),
      401,
      "track without receipt token",
    );
  });
  await step("citizen cannot use staff resolution operations", async () => {
    for (const op of ["list", "outcomes", "tasks", "login", "logout", "switch"]) {
      status(
        await postJson("citizen", "/api/v1/resolution", { ...LIST_BODY, op }),
        403,
        `citizen op ${op}`,
      );
    }
    status(
      await call("citizen", "/training/cases", { method: "POST" }),
      404,
      "citizen POST /training/cases",
    );
  });
  await step("citizen can read the village board", async () => {
    const res = await postJson("citizen", "/api/v1/village", {
      op: "board",
      taluka: "Nanded",
      locality: "CIDCO",
    });
    status(res, 200, "citizen village board");
    const board = json<{ items: unknown[] }>(res, "village board");
    assert.ok(Array.isArray(board.items));
  });

  console.log("\nPublic Open311 adapter (read-only)");
  let open311FirstId = "";
  await step("citizen can read the 30 seeded Open311 services", async () => {
    const res = await call("citizen", "/api/v1/open311/georeport/v2/services");
    status(res, 200, "open311 services");
    const services = json<
      Array<{
        service_code: string;
        service_name: string;
        description: string;
        metadata: boolean;
        type: string;
        group: string;
      }>
    >(res, "open311 services");
    assert.equal(services.length, 30);
    for (const service of services) {
      assert.match(service.service_code, /^C\d{3}$/);
      assert.equal(typeof service.service_name, "string");
      assert.equal(service.metadata, false);
      assert.equal(service.type, "realtime");
      assert.equal(typeof service.group, "string");
    }
  });
  await step("Open311 request list is masked and excludes private fields", async () => {
    const res = await call(
      "citizen",
      "/api/v1/open311/georeport/v2/requests?limit=5",
    );
    status(res, 200, "open311 requests");
    const rows = json<
      Array<{
        service_request_id: string;
        status: string;
        status_notes: string;
        service_code: string | null;
        service_name: string | null;
        requested_datetime: string;
        updated_datetime: string;
        address_area: string | null;
      }>
    >(res, "open311 requests");
    assert.ok(rows.length > 0 && rows.length <= 5);
    const allowed = new Set([
      "service_request_id",
      "status",
      "status_notes",
      "service_code",
      "service_name",
      "requested_datetime",
      "updated_datetime",
      "address_area",
    ]);
    for (const row of rows) {
      assert.match(row.service_request_id, /^[0-9a-f-]{36}$/i);
      assert.ok(row.status === "open" || row.status === "closed");
      assert.ok(row.status_notes.length > 0);
      for (const key of Object.keys(row)) {
        assert.ok(allowed.has(key), `unexpected Open311 field: ${key}`);
      }
    }
    open311FirstId = rows[0]!.service_request_id;
  });
  await step("Open311 request detail matches the list projection", async () => {
    assert.ok(open311FirstId, "no Open311 request id was loaded");
    const res = await call(
      "citizen",
      `/api/v1/open311/georeport/v2/requests/${open311FirstId}`,
    );
    status(res, 200, "open311 detail");
    const rows = json<Array<{ service_request_id: string }>>(res, "open311 detail");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.service_request_id, open311FirstId);
    assert.doesNotMatch(
      res.text,
      /receipt_hash|complaint_text|identity_hiding|sensitive|public_request_id/i,
    );
  });
  await step("Open311 unknown request id returns 404", async () => {
    status(
      await call(
        "citizen",
        "/api/v1/open311/georeport/v2/requests/00000000-0000-0000-0000-000000000000",
      ),
      404,
      "open311 unknown detail",
    );
  });

  console.log("\nStaff sessions, role scopes and desk reads");
  for (const role of ["officer", "department", "worker", "admin"] as const) {
    await step(`${role} injected session is scoped correctly`, async () => {
      const expected = STAFF_EXPECTED[role];
      const res = await postJson(role, "/api/v1/resolution", LIST_BODY);
      status(res, 200, `${role} list`);
      const desk = json<Desk>(res, `${role} list`);
      desks[role] = desk;
      assert.equal(desk.role, role);
      assert.equal(desk.person, expected.person);
      assert.equal(desk.district, "Nanded");
      assert.equal(desk.total, expected.total);
      assert.ok(Array.isArray(desk.trainingPeople));
      assert.ok(desk.trainingPeople.length > 0);
      for (const person of expected.trainingIncludes) {
        assert.ok(desk.trainingPeople.includes(person), `${role} trainingPeople missing ${person}`);
      }
      assert.ok(Array.isArray(desk.cases));
      if (role === "department") {
        assert.equal(desk.department, "D002");
        assert.ok(desk.cases.every((row) => row.department === "D002"));
        assert.ok(desk.cases.every((row) => !row.protected));
      }
      if (role === "worker") {
        assert.equal(desk.department, "D002");
        assert.ok(desk.cases.every((row) => row.department === "D002"));
        assert.ok(desk.cases.every((row) => !row.protected));
      }
      if (role === "admin") {
        assert.ok(desk.cases.every((row) => row.description == null));
        assert.ok(desk.cases.every((row) => row.location == null));
        assert.ok(desk.cases.every((row) => row.note == null));
        assert.ok(desk.cases.every((row) => row.proof == null));
        assert.ok(desk.cases.every((row) => row.photos == null));
      }
    });
    await step(`${role} cannot call login/logout/switch through the portal`, async () => {
      for (const op of ["login", "logout", "switch"]) {
        status(
          await postJson(role, "/api/v1/resolution", {
            op,
            member: "12345678-1234-4123-8123-123456789012",
          }),
          403,
          `${role} op ${op}`,
        );
      }
    });
    await step(`${role} cannot call citizen-only receipt operations`, async () => {
      for (const op of ["track", "respond", "comparison", "demo_intake"]) {
        status(
          await postJson(role, "/api/v1/resolution", {
            op,
            report: "GRV-00016",
            description: "Smoke test synthetic complaint",
            category: "C003",
            key: "12345678-1234-4123-8123-123456789012",
          }),
          403,
          `${role} op ${op}`,
        );
      }
    });
  }

  await step("officer keeps district scope and reviews a safe report", async () => {
    let safe: CaseRow | undefined;
    let protectedCase: CaseRow | undefined;
    for (let offset = 0; offset < 800 && (!safe || !protectedCase); offset += 100) {
      const res = await postJson("officer", "/api/v1/resolution", {
        ...LIST_BODY,
        offset,
        limit: 100,
      });
      status(res, 200, `officer list offset ${offset}`);
      const cases = json<Desk>(res, "officer list").cases;
      safe ??= cases.find((row) => !row.protected);
      protectedCase ??= cases.find((row) => row.protected);
      if (safe && protectedCase) break;
    }
    assert.ok(safe, "no non-protected officer case was found");
    assert.ok(protectedCase, "no protected officer case was found");
    const review = await postJson("officer", "/training/review", { report: safe.report });
    status(review, 200, "officer /training/review");
    const result = json<{ sla?: { risk_band?: string }; related?: unknown[] }>(review, "review");
    assert.equal(typeof result.sla?.risk_band, "string");
    assert.ok(Array.isArray(result.related));
    status(
      await postJson("officer", "/training/review", { report: protectedCase.report }),
      403,
      "protected review",
    );
    status(await postJson("officer", "/training/unknown", {}), 403, "unknown desk tool");
  });
  await step("officer /training/incidents returns confirmed incident groups", async () => {
    const res = await postJson("officer", "/training/incidents", {});
    status(res, 200, "officer incidents");
    assert.ok(Array.isArray(json<unknown[]>(res, "incidents")));
  });
  await step("officer can read the village board with the Mira session", async () => {
    const res = await postJson("officer", "/api/v1/village", {
      op: "board",
      taluka: "Nanded",
      locality: "CIDCO",
    });
    status(res, 200, "officer village board");
    assert.ok(Array.isArray(json<{ items: unknown[] }>(res, "officer board").items));
  });

  await step("department reads its task list and is denied outcomes", async () => {
    status(
      await postJson("department", "/api/v1/resolution", { op: "tasks" }),
      200,
      "department tasks",
    );
    status(
      await postJson("department", "/api/v1/resolution", {
        op: "outcomes",
        from: "2020-01-01",
        to: "2030-12-31",
        source: "SYNTHETIC_DEMO",
      }),
      403,
      "department outcomes",
    );
  });
  await step("worker reads its task list and is denied outcomes", async () => {
    status(
      await postJson("worker", "/api/v1/resolution", { op: "tasks" }),
      200,
      "worker tasks",
    );
    status(
      await postJson("worker", "/api/v1/resolution", {
        op: "outcomes",
        from: "2020-01-01",
        to: "2030-12-31",
        source: "SYNTHETIC_DEMO",
      }),
      403,
      "worker outcomes",
    );
  });
  await step("non-officer staff are denied officer desk tools", async () => {
    for (const role of ["department", "worker", "admin"] as const) {
      status(await postJson(role, "/training/incidents", {}), 403, `${role} incidents`);
      status(
        await postJson(role, "/training/review", { report: "GRV-00016" }),
        403,
        `${role} review`,
      );
    }
  });
  await step("officer is denied admin outcomes and health", async () => {
    status(
      await postJson("officer", "/api/v1/resolution", {
        op: "outcomes",
        from: "2020-01-01",
        to: "2030-12-31",
        source: "SYNTHETIC_DEMO",
      }),
      403,
      "officer outcomes",
    );
    status(await call("officer", "/api/v1/system/health"), 404, "officer health");
  });
  await step("admin can read outcomes and system health", async () => {
    const outcomes = await postJson("admin", "/api/v1/resolution", {
      op: "outcomes",
      from: "2020-01-01",
      to: "2030-12-31",
      source: "SYNTHETIC_DEMO",
    });
    status(outcomes, 200, "admin outcomes");
    const metrics = json<{ reports?: number; breakdown?: unknown[] }>(outcomes, "outcomes");
    assert.equal(typeof metrics.reports, "number");
    assert.ok(Array.isArray(metrics.breakdown));
    const health = await call("admin", "/api/v1/system/health");
    status(health, 200, "admin health");
    const body = json<{ status?: string; checks?: { database?: string } }>(health, "health");
    assert.equal(body.status, "ok");
    assert.equal(body.checks?.database, "ok");
    status(await call("department", "/api/v1/system/health"), 404, "department health");
    status(await call("citizen", "/api/v1/system/health"), 404, "citizen health");
  });

  console.log("\nPersona switching and cross-role isolation");
  await step("officer persona switch to Inspector hides protected cases", async () => {
    const res = await postJson(
      "officer",
      "/api/v1/resolution",
      LIST_BODY,
      { "x-training-person": "Inspector" },
    );
    status(res, 200, "officer Inspector");
    const desk = json<Desk>(res, "officer Inspector");
    assert.equal(desk.role, "officer");
    assert.equal(desk.person, "Inspector");
    assert.ok(desk.total < 800);
    assert.ok(desk.cases.every((row) => !row.protected));
  });
  await step("department persona switch to Lead D003 keeps D003 scope", async () => {
    const res = await postJson(
      "department",
      "/api/v1/resolution",
      LIST_BODY,
      { "x-training-person": "Lead D003" },
    );
    status(res, 200, "department Lead D003");
    const desk = json<Desk>(res, "department Lead D003");
    assert.equal(desk.role, "department");
    assert.equal(desk.person, "Lead D003");
    assert.equal(desk.department, "D003");
    assert.ok(desk.cases.every((row) => row.department === "D003"));
  });
  await step("worker persona switch to Crew D003 keeps D003 scope", async () => {
    const res = await postJson(
      "worker",
      "/api/v1/resolution",
      LIST_BODY,
      { "x-training-person": "Crew D003" },
    );
    status(res, 200, "worker Crew D003");
    const desk = json<Desk>(res, "worker Crew D003");
    assert.equal(desk.role, "worker");
    assert.equal(desk.person, "Crew D003");
    assert.equal(desk.department, "D003");
    assert.ok(desk.cases.every((row) => row.department === "D003"));
  });
  await step("admin persona switch to Asha stays an admin session", async () => {
    const res = await postJson(
      "admin",
      "/api/v1/resolution",
      LIST_BODY,
      { "x-training-person": "Asha" },
    );
    status(res, 200, "admin Asha");
    const desk = json<Desk>(res, "admin Asha");
    assert.equal(desk.role, "admin");
    assert.equal(desk.person, "Asha");
    assert.equal(desk.total, 800);
  });
  await step("cross-role and unknown training personas are rejected", async () => {
    const cases: [PortalRole, string][] = [
      ["officer", "Crew D002"],
      ["department", "Mira"],
      ["worker", "Lead D002"],
      ["admin", "Inspector"],
      ["officer", "Nobody"],
      ["admin", "Mira"],
    ];
    for (const [role, person] of cases) {
      const res = await postJson(
        role,
        "/api/v1/resolution",
        LIST_BODY,
        { "x-training-person": person },
      );
      status(res, 403, `${role} persona ${person}`);
    }
  });
  await step("staff community routes only allow the primary officer/admin identity", async () => {
    const board = { op: "board", taluka: "Nanded", locality: "CIDCO" };
    const adminBoard = await postJson("admin", "/api/v1/village", board);
    status(adminBoard, 200, "admin village board");
    assert.ok(Array.isArray(json<{ items: unknown[] }>(adminBoard, "admin board").items));
    status(
      await postJson("admin", "/api/v1/village", board, { "x-training-person": "Asha" }),
      403,
      "admin Asha village board",
    );
    status(
      await postJson("officer", "/api/v1/village", board, { "x-training-person": "Inspector" }),
      403,
      "officer Inspector village board",
    );
    status(await postJson("department", "/api/v1/village", board), 404, "department village");
    status(await postJson("worker", "/api/v1/village", board), 404, "worker village");
  });

  console.log("\nGateway isolation (Host, Origin, path and method)");
  await step("mismatched Host header is rejected", async () => {
    const res = await call("citizen", "/", {
      headers: { host: `127.0.0.1:${portalPort(base, "officer")}` },
    });
    status(res, 403, "cross-portal Host");
  });
  await step("foreign Origin is rejected and same-portal Origin is allowed", async () => {
    const foreign = await call("officer", "/", {
      headers: { origin: "http://evil.example" },
    });
    status(foreign, 403, "foreign Origin");
    const same = await call("officer", "/", {
      headers: { origin: origin("officer") },
    });
    status(same, 200, "same Origin");
  });
  await step("encoded path traversal and old API routes are blocked", async () => {
    status(await call("citizen", "/my-cases/%2e%2e/resolution"), 404, "encoded traversal");
    status(
      await call("citizen", "/api/v1/grievances/GRV-00016"),
      404,
      "citizen old grievance route",
    );
    status(await call("officer", "/api/v1/officer/queue"), 404, "officer old queue route");
    status(await call("citizen", "/", { method: "POST" }), 404, "POST /");
  });
  await step("non-JSON resolution POST is rejected", async () => {
    status(await call("officer", "/api/v1/resolution", { method: "POST" }), 415, "non-JSON POST");
  });
  await step("voice intake is disabled when speech capability is false", async () => {
    if (speechEnabled) {
      skip("voice intake disabled", "portals advertise speech=true; external provider not called");
      return;
    }
    const boundary = "smoke-boundary";
    const res = await call("citizen", "/api/v1/intake/voice", {
      method: "POST",
      headers: {
        "content-type": `multipart/form-data; boundary=${boundary}`,
        origin: origin("citizen"),
      },
      body: `--${boundary}\r\nContent-Disposition: form-data; name="a"\r\n\r\nx\r\n--${boundary}--\r\n`,
    });
    status(res, 403, "voice intake");
  });

  console.log("");
  if (results.length) {
    console.error(`Portal smoke test failed: ${passed} passed, ${results.length} failed, ${skipped} skipped`);
    for (const failure of results) {
      console.error(`\n${failure.name}`);
      console.error(failure.error instanceof Error ? failure.error.stack ?? failure.error.message : String(failure.error));
    }
    process.exit(1);
  }
  console.log(`Portal smoke test passed: ${passed} checks passed, ${skipped} skipped`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
