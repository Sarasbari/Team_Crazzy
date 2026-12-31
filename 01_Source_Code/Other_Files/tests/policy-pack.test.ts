import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { evaluatePolicyCase } from "@/lib/policy-pack/evaluate";
import { loadSnapshot, readPolicyFiles } from "@/lib/policy-pack/files";
import { parsePolicySnapshot, type PolicyFiles } from "@/lib/policy-pack/parse";

const csv = (...lines: string[]) => "\uFEFF" + lines.join("\r\n") + "\r\n";
const deptHeader =
  "department_id,department_name,service_scope,jurisdiction_type,jurisdiction_mapping,contact_email_demo,contact_channel,mock_webhook_id,is_real_contact,notes";
const dept = (id: string, name: string) =>
  `${id},${name},scope,District-wide,All,demo@example.invalid,Mock,MOCK-WEBHOOK-${id},False,synthetic`;
const catHeader =
  "category_id,category,subcategory,responsible_department_id,responsible_department,default_assignee,sla_days,sensitive,identity_hiding,default_priority,auto_resolution_allowed,policy_note,required_fields,evidence_mode,escalation_hours";
const cat = (
  id: string,
  o: Partial<Record<"dept" | "sla" | "sensitive" | "hiding" | "auto" | "fields" | "evidence" | "hours", string>> = {},
) =>
  [
    id, "Roads", "Potholes", o.dept ?? "D001", "Works", "Works - Duty Officer (Demo)", o.sla ?? "3",
    o.sensitive ?? "False", o.hiding ?? "False", "HIGH", o.auto ?? "True", "note",
    o.fields ?? "landmark|sites|blocked|impact", o.evidence ?? "before_after", o.hours ?? "12|6",
  ].join(",");

function files(change: Partial<PolicyFiles> = {}): PolicyFiles {
  return {
    departments: csv(deptHeader, dept("D001", "Works"), dept("D021", "Road Cell")),
    categories: csv(catHeader, cat("C001"), cat("C002", { sensitive: "True", auto: "False", fields: "" })),
    fields: csv(
      "field_id,prompt,type,constraint",
      "landmark,Landmark,text,",
      "sites,Sites,integer,1..100",
      "blocked,Blocked,boolean,",
      "impact,Impact,enum,single|street",
    ),
    localRules: csv("category_id,taluka,department_id,sla_days,require_review", "C001,Loha,D021,2,True"),
    ...change,
  };
}

function snapshot() {
  const parsed = parsePolicySnapshot(4, files());
  assert.ok(parsed.ok, JSON.stringify(!parsed.ok && parsed.errors));
  return parsed.snapshot;
}

const good = { landmark: "Main square", sites: 5, blocked: false, impact: "street" };
const input = { categoryId: "C001", taluka: "Nanded", submittedOn: "2026-12-28", answers: good };

describe("policy evaluator", () => {
  test("uses master defaults when no local rule matches", () => {
    assert.deepEqual(evaluatePolicyCase(snapshot(), input), {
      categoryId: "C001",
      departmentId: "D001",
      departmentName: "Works",
      mockWebhookId: "MOCK-WEBHOOK-D001",
      assignee: "Works - Duty Officer (Demo)",
      slaDays: 3,
      dueOn: "2026-12-31",
      protected: false,
      reviewRequired: false,
      reviewReasons: [],
      missingFields: [],
      invalidFields: [],
      evidenceMode: "before_after",
      escalationHours: [12, 6],
    });
  });

  test("an exact local rule replaces department, deadline and duty officer", () => {
    const d = evaluatePolicyCase(snapshot(), { ...input, taluka: "Loha" });
    assert.equal(d.departmentId, "D021");
    assert.equal(d.assignee, "Road Cell - Duty Officer (Demo)");
    assert.equal(d.dueOn, "2026-12-30");
    assert.deepEqual(d.reviewReasons, ["LOCAL_RULE"]);
  });

  test("protected and non-auto categories require review", () => {
    const d = evaluatePolicyCase(snapshot(), { ...input, categoryId: "C002" });
    assert.equal(d.protected, true);
    assert.deepEqual(d.reviewReasons, ["SENSITIVE", "AUTO_RESOLUTION_DISABLED"]);
  });

  test("reports missing and invalid answers separately", () => {
    const d = evaluatePolicyCase(snapshot(), {
      ...input,
      answers: { landmark: "  ", sites: 101, blocked: "true" },
    });
    assert.deepEqual(d.missingFields, ["impact"]);
    assert.deepEqual(d.invalidFields, ["landmark", "sites", "blocked"]);
  });

  test("integer answers must be whole JSON numbers inside inclusive bounds", () => {
    const invalid = (sites: unknown) =>
      evaluatePolicyCase(snapshot(), { ...input, answers: { ...good, sites } }).invalidFields;
    assert.deepEqual(invalid(1), []);
    assert.deepEqual(invalid(100), []);
    for (const value of [0, 101, 1.5, "5", true, null]) assert.deepEqual(invalid(value), ["sites"], String(value));
  });

  test("rejects an unknown category and an impossible date", () => {
    assert.throws(() => evaluatePolicyCase(snapshot(), { ...input, categoryId: "C999" }), /C999/);
    assert.throws(() => evaluatePolicyCase(snapshot(), { ...input, submittedOn: "2026-02-30" }), /date/i);
  });

  test("earlier versions default to 24 and 12 hours with no evidence mode", () => {
    const parsed = parsePolicySnapshot(1, {
      departments: files().departments,
      categories: csv(
        catHeader.split(",").slice(0, 12).join(","),
        cat("C001").split(",").slice(0, 12).join(","),
      ),
    });
    assert.ok(parsed.ok);
    const d = evaluatePolicyCase(parsed.snapshot, { ...input, answers: {} });
    assert.deepEqual(d.escalationHours, [24, 12]);
    assert.equal(d.evidenceMode, null);
    assert.deepEqual(d.missingFields, []);
  });
});

describe("policy validation", () => {
  const rejects = (change: Partial<PolicyFiles>, row: number, cause: RegExp) => {
    const parsed = parsePolicySnapshot(4, files(change));
    assert.equal(parsed.ok, false);
    if (parsed.ok) return;
    assert.ok(
      parsed.errors.some((e) => e.row === row && cause.test(e.cause)),
      JSON.stringify(parsed.errors),
    );
  };
  const categories = (...rows: string[]) => ({ categories: csv(catHeader, ...rows) });

  test("duplicate keys", () => rejects(categories(cat("C001"), cat("C001")), 3, /C001 repeats line 2/));
  test("unknown department", () => rejects(categories(cat("C001", { dept: "D999" })), 2, /D999/));
  test("unknown field", () => rejects(categories(cat("C001", { fields: "floor_number" })), 2, /floor_number/));
  test("protected auto-resolution", () =>
    rejects(categories(cat("C001", { hiding: "True" })), 2, /auto/i));
  test("nonpositive deadline", () => rejects(categories(cat("C001", { sla: "0" })), 2, /sla_days/));
  test("non-literal boolean", () => rejects(categories(cat("C001", { sensitive: "yes" })), 2, /sensitive/));
  test("bad escalation pair", () => rejects(categories(cat("C001", { hours: "12" })), 2, /escalation_hours/));
  test("local rule for unknown category", () =>
    rejects(
      { localRules: csv("category_id,taluka,department_id,sla_days,require_review", "C404,Loha,D021,2,True") },
      2,
      /C404/,
    ));
  test("duplicate local rule", () =>
    rejects(
      {
        localRules: csv(
          "category_id,taluka,department_id,sla_days,require_review",
          "C001,Loha,D021,2,True",
          "C001,Loha,D001,3,False",
        ),
      },
      3,
      /repeats line 2/,
    ));
  test("a V4 pack without its required files", () =>
    rejects({ fields: undefined }, 1, /missing/i));
  test("a missing column", () =>
    rejects({ departments: csv("department_id,department_name", "D001,Works") }, 1, /column/i));
});

// The organizer packs are not in git, so these run only where they are present.
const data = path.join(process.cwd(), "Database", "data");
describe("organizer packs", { skip: !existsSync(path.join(data, "V4")) }, () => {
  for (const [version, categories] of [[1, 30], [2, 40], [3, 50], [4, 60]] as const) {
    test(`V${version} validates`, () => {
      const parsed = loadSnapshot(data, version);
      assert.ok(parsed.ok, JSON.stringify(!parsed.ok && parsed.errors));
      assert.equal(parsed.snapshot.categories.size, categories);
    });
  }

  for (const [file, row] of [
    ["duplicate_id.csv", 52],
    ["unknown_department.csv", 9],
    ["unknown_field.csv", 8],
    ["unsafe_closure.csv", 18],
  ] as const) {
    test(`${file} is rejected at line ${row}`, () => {
      const parsed = parsePolicySnapshot(3, {
        ...readPolicyFiles(data, 3),
        categories: readFileSync(path.join(data, "invalid_V3", file), "utf8"),
      });
      assert.equal(parsed.ok, false);
      if (!parsed.ok) assert.deepEqual([...new Set(parsed.errors.map((e) => e.row))], [row]);
    });
  }
});
