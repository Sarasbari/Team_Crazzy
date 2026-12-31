import test from "node:test";
import assert from "node:assert/strict";
import { seededCity } from "../../scripts/seed-city";
import { digest } from "../../../Backend/lib/auth/receipt";
import { answer, type Snapshot } from "../../../Backend/lib/intelligence";

test("Paper City imports all rows, scopes resident history and enforces each training role", async () => {
  const { db, sessions, receipts, rpc, actor, edition } = await seededCity();
  try {
    const water = edition.find((row) => row.id === "D002")!;
    assert.equal(water.total, 84);
    assert.equal(water.closed, 33);
    assert.equal(water.resolved, 27);
    assert.ok(edition.every((row) => Number(row.total) >= 5));
    assert.doesNotMatch(
      JSON.stringify(edition),
      /GRV-|complaint_text|locality|receipt/,
    );
    const result = await db.query(`
      select (select count(*)::int from departments) departments,
        (select count(*)::int from category_master) categories,
        count(*)::int total, count(*) filter(where sensitive)::int protected,
        count(*) filter(where data_origin<>'SYNTHETIC_DEMO')::int live,
        count(*) filter(where citizen_id is not null)::int owned,
        count(*) filter(where citizen_id is not null and (sensitive or identity_hiding))::int leaked
      from grievances join resolution_cases on report=grievance_id
      left join citizen_cases using(grievance_id)`);
    assert.deepEqual(result.rows[0], {
      departments: 20,
      categories: 30,
      total: 800,
      protected: 127,
      live: 0,
      owned: 12,
      leaked: 0,
    });
    const [first, second] = [...receipts.keys()];
    await assert.rejects(
      rpc(digest(receipts.get(first!)!), "track", { report: second }),
    );
    for (const [role, token] of sessions) {
      const desk = await rpc(digest(token), "list", {
        filter: "all",
        offset: 0,
        limit: 25,
        search: "",
      });
      assert.equal(desk.role, role);
      assert.equal(
        desk.total,
        role === "worker" ? 10 : role === "department" ? 79 : 800,
      );
      if (role === "worker" || role === "department") {
        const rows = desk.cases as { department: string }[];
        assert.ok(rows.every((r) => r.department === "D002"));
      }
    }
    const board = await db.query<{ title: string }>(
      "select item->'content'->>'title' title from jsonb_array_elements(village_board($1,$2)->'items') item",
      [actor, { op: "board", taluka: "Nanded", locality: "CIDCO" }],
    );
    assert.deepEqual(board.rows.map((row) => row.title).sort(), [
      "Add a useful location to your report",
      "How to follow a repair in your neighbourhood",
      "Keep your private receipt code safe",
      "Water supply reports in the district",
    ]);
    const sources = await db.query<{ data: Snapshot }>(
      "select civic_intelligence($1,$2) data",
      [actor, { op: "sources", taluka: "Nanded", locality: "CIDCO" }],
    );
    const snapshot = sources.rows[0]!.data;
    for (const [lang, wording] of [["en", /sample reports/], ["hi", /शिकायतें/], ["mr", /तक्रारी/]] as const) {
      const reply = answer(snapshot, "पाणी पुरवठ्याच्या किती तक्रारी आहेत?", lang);
      assert.match(reply.text, wording);
      assert.match(reply.text, /84/);
      assert.doesNotMatch(JSON.stringify(reply), /training history|C003/);
    }
    for (const notice of snapshot.notices) {
      assert.ok(notice.content.translations?.hi, notice.content.title);
      assert.ok(notice.content.translations?.mr, notice.content.title);
    }
  } finally {
    await db.close();
  }
});

import { deskTool } from "../../scripts/portal-tools";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { randomUUID } from "node:crypto";

test("Officer analysis preserves separate receipts and rejects protected, cross-role and unrelated links", async () => {
  const city = await seededCity();
  const { db, sessions, rpc } = city;
  const request = (
    input: object,
    role = "officer",
    path = "/training/review",
  ) => {
    const req = new IncomingMessage(new Socket());
    req.method = "POST";
    req.headers["content-type"] = "application/json";
    req.push(JSON.stringify(input));
    req.push(null);
    return deskTool(city, role, sessions.get(role)!, path, req);
  };
  try {
    const reports = [];
    for (let i = 0; i < 2; i++) {
      const { report } = await rpc(digest(randomUUID()), "demo_intake", {
        key: randomUUID(),
        description: "Burst pipeline beside the garden gate",
        category: "C003",
      });
      reports.push(report);
    }
    const input = { report: reports[0], link: reports[1] };
    const restricted = (
      await db.query<{ id: string }>(
        "select grievance_id id from grievances where sensitive limit 1",
      )
    ).rows[0]!.id;
    assert.equal((await request({ report: restricted })).status, 403);
    assert.equal((await request({ ...input, link: "GRV-00001" })).status, 403);
    for (const role of ["worker", "admin", "department"])
      assert.equal((await request(input, role)).status, 403);
    await assert.rejects(city.sessionFor("worker", "Mira"));
    for (let i = 0; i < 2; i++) {
      const review = await request(input);
      assert.equal(review.status, 200);
      assert.match(JSON.stringify(review.data), /risk_band/);
    }
    const incidents = await request({}, "officer", "/training/incidents");
    assert.equal((incidents.data as unknown[]).length, 1);
    assert.deepEqual(
      (incidents.data as { reports: string[] }[])[0]!.reports,
      reports,
    );
    assert.equal(
      (
        await db.query(
          "select * from resolution_events where action='INCIDENT_LINK'",
        )
      ).rows.length,
      2,
    );
  } finally {
    await db.close();
  }
});
