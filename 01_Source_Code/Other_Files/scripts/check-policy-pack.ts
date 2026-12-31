/**
 * Offline batch check of the organizer policy packs. No database, model or network.
 *
 *   npm run policy:check -- [--data data] [--out <dir>] [--expected <dir>]
 *
 * Writes V<n>.csv decisions to --out. With --expected, compares each
 * <dir>/V<n>.csv row by test_id on whichever result columns that file has.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { parse } from "csv-parse/sync";

import { evaluatePolicyCase } from "../../Backend/lib/policy-pack/evaluate";
import { loadSnapshot, readPolicyFiles } from "../../Backend/lib/policy-pack/files";
import {
  localRuleKey,
  parsePolicySnapshot,
  type PolicyError,
  type PolicySnapshot,
} from "../../Backend/lib/policy-pack/parse";

const DEMO_DATE = "2026-12-29";
const COLUMNS = [
  "test_id",
  "state",
  "department_id",
  "due_on",
  "review_required",
  "protected",
  "missing_fields",
  "invalid_fields",
  "evidence_mode",
  "escalation_hours",
] as const;

type Result = Record<(typeof COLUMNS)[number], string>;

const { values } = parseArgs({
  options: {
    data: { type: "string", default: "Database/data" },
    out: { type: "string", default: path.join(tmpdir(), "nivaran-policy-check") },
    expected: { type: "string" },
  },
});
const data = values.data;
let failures = 0;

const say = (line: string) => process.stdout.write(line + "\n");
const fail = (line: string) => {
  failures++;
  say("FAIL " + line);
};
const describe = (errors: PolicyError[]) =>
  errors.slice(0, 5).map((e) => `${e.file} line ${e.row}: ${e.cause}`).join("; ");
const readCsv = (file: string) =>
  parse(readFileSync(file, "utf8"), { bom: true, columns: true, skip_empty_lines: true }) as Record<string, string>[];
const flag = (value: boolean) => (value ? "True" : "False");

function decide(snapshot: PolicySnapshot, row: Record<string, string>): Result {
  const answers: unknown = JSON.parse(row.answers_json!);
  if (typeof answers !== "object" || answers === null || Array.isArray(answers))
    throw new Error("answers_json is not an object");
  const d = evaluatePolicyCase(snapshot, {
    categoryId: row.category_id!,
    taluka: row.taluka!,
    submittedOn: row.submitted_on!,
    answers: answers as Record<string, unknown>,
  });
  return {
    test_id: row.test_id!,
    state: row.state!,
    department_id: d.departmentId,
    due_on: d.dueOn,
    review_required: flag(d.reviewRequired),
    protected: flag(d.protected),
    missing_fields: d.missingFields.join("|"),
    invalid_fields: d.invalidFields.join("|"),
    evidence_mode: d.evidenceMode ?? "",
    escalation_hours: d.escalationHours.join("|"),
  };
}

/** Field lists are compared as sets, so the order in an expected file does not matter. */
const normal = (column: string, value: string) =>
  column.endsWith("_fields") ? value.split("|").sort().join("|") : value;

function compare(version: number, results: Result[]): void {
  const file = path.join(values.expected!, `V${version}.csv`);
  if (!existsSync(file)) return void say(`  no expected file at ${file}`);
  const byId = new Map(results.map((r) => [r.test_id, r]));
  let mismatches = 0;
  const rows = readCsv(file);
  const columns = COLUMNS.filter((c) => c !== "test_id" && rows[0] && c in rows[0]);
  if (!columns.length) return fail(`${file} has no comparable columns`);
  for (const row of rows) {
    const actual = byId.get(row.test_id!);
    const wrong = columns.filter((c) => !actual || normal(c, row[c]!) !== normal(c, actual[c]));
    if (wrong.length && ++mismatches <= 10)
      say(`  ${row.test_id}: ${wrong.map((c) => `${c} expected "${row[c]}" got "${actual?.[c] ?? "no row"}"`).join(", ")}`);
  }
  if (mismatches) fail(`V${version}: ${mismatches} of ${rows.length} expected rows differ`);
  else say(`  ${rows.length} expected rows match on ${columns.join(", ")}`);
}

mkdirSync(values.out, { recursive: true });

for (const version of [2, 3, 4]) {
  const parsed = loadSnapshot(data, version);
  if (!parsed.ok) {
    fail(`V${version} rejected: ${describe(parsed.errors)}`);
    continue;
  }
  const { snapshot } = parsed;
  const results: Result[] = [];
  let local = 0;
  for (const row of readCsv(path.join(data, `V${version}`, "policy_cases.csv"))) {
    try {
      results.push(decide(snapshot, row));
      if (snapshot.localRules.has(localRuleKey(row.category_id!, row.taluka!))) local++;
    } catch (error: unknown) {
      fail(`V${version} ${row.test_id}: ${error instanceof Error ? error.message : "unreadable row"}`);
    }
  }
  const count = (test: (r: Result) => boolean) => results.filter(test).length;
  say(
    `V${version}: departments ${snapshot.departments.size}, categories ${snapshot.categories.size}, ` +
      `fields ${snapshot.fields.size}, local rules ${snapshot.localRules.size}, cases ${results.length}`,
  );
  say(
    `  NEW/OPEN ${count((r) => r.state === "NEW")}/${count((r) => r.state === "OPEN")}, local matches ${local}, ` +
      `review ${count((r) => r.review_required === "True")}, protected ${count((r) => r.protected === "True")}, ` +
      `missing or invalid ${count((r) => Boolean(r.missing_fields || r.invalid_fields))}, ` +
      `due before ${DEMO_DATE} ${count((r) => r.due_on < DEMO_DATE)}`,
  );
  const lines = [COLUMNS.join(","), ...results.map((r) => COLUMNS.map((c) => r[c]).join(","))];
  writeFileSync(path.join(values.out, `V${version}.csv`), lines.join("\n") + "\n");
  if (values.expected) compare(version, results);
}

if (values.expected && ![2, 3, 4].some((v) => existsSync(path.join(values.expected!, `V${v}.csv`))))
  fail(`no V2.csv, V3.csv or V4.csv in ${values.expected}`);

const invalidDir = path.join(data, "invalid_V3");
if (existsSync(invalidDir)) {
  for (const file of readdirSync(invalidDir).filter((f) => f.endsWith(".csv"))) {
    const parsed = parsePolicySnapshot(3, {
      ...readPolicyFiles(data, 3),
      categories: readFileSync(path.join(invalidDir, file), "utf8"),
    });
    if (parsed.ok) fail(`${file} was accepted`);
    else say(`rejected ${file}: ${describe(parsed.errors)}`);
  }
}

say(`Decisions written to ${values.out}`);
say(failures ? `${failures} failure(s)` : "All checks passed");
process.exitCode = failures ? 1 : 0;
