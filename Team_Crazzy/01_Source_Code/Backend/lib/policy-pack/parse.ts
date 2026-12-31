/**
 * Parses and validates one complete policy snapshot (four CSV files).
 * Pure: no file system, database or model access. A snapshot is returned only
 * when every file is valid, so a caller can never apply part of an update.
 */
import { parse } from "csv-parse/sync";
import { NANDED_TALUKAS } from "@/lib/constants/nanded";

export interface PolicyFiles {
  departments: string;
  categories: string;
  fields?: string;
  localRules?: string;
}

export type EvidenceMode = "before_after" | "officer_note";

export interface PolicyDepartment {
  id: string;
  name: string;
  mockWebhookId: string;
}

export interface PolicyCategory {
  id: string;
  departmentId: string;
  assignee: string;
  slaDays: number;
  sensitive: boolean;
  identityHiding: boolean;
  autoResolutionAllowed: boolean;
  defaultPriority: string;
  requiredFields: string[];
  evidenceMode: EvidenceMode | null;
  escalationHours: [supervisor: number, senior: number];
}

export type PolicyField = { id: string; prompt: string } & (
  | { type: "text" }
  | { type: "boolean" }
  | { type: "integer"; min: number; max: number }
  | { type: "enum"; choices: string[] }
);

export interface LocalRule {
  departmentId: string;
  slaDays: number;
  requireReview: boolean;
}

export interface PolicySnapshot {
  version: number;
  departments: ReadonlyMap<string, PolicyDepartment>;
  categories: ReadonlyMap<string, PolicyCategory>;
  fields: ReadonlyMap<string, PolicyField>;
  localRules: ReadonlyMap<string, LocalRule>;
}

/** `row` is the CSV line number including the header line. */
export interface PolicyError {
  file: string;
  row: number;
  cause: string;
}

export type PolicyParseResult =
  | { ok: true; snapshot: PolicySnapshot }
  | { ok: false; errors: PolicyError[] };

export const localRuleKey = (categoryId: string, taluka: string): string => `${categoryId}\u0000${taluka}`;

const DEFAULT_ESCALATION_HOURS: [number, number] = [24, 12];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const TALUKAS: ReadonlySet<string> = new Set(NANDED_TALUKAS);
const INTEGER_RANGE = /^(-?\d+)\.\.(-?\d+)$/;

type Row = Record<string, string>;
type Fail = (cause: string) => void;

function readRows(
  file: string,
  text: string | undefined,
  columns: string[],
  errors: PolicyError[],
  each: (row: Row, line: number, fail: Fail) => void,
): void {
  const report = (row: number, cause: string) => errors.push({ file, row, cause });
  if (text === undefined) return void report(1, "Required file is missing");
  let records: { record: Row; info: { lines: number } }[];
  let header: string[] = [];
  try {
    records = parse(text, {
      bom: true,
      skip_empty_lines: true,
      info: true,
      columns: (names: string[]) => (header = names),
    }) as unknown as typeof records;
  } catch (error: unknown) {
    const line = (error as { lines?: number }).lines ?? 1;
    return void report(line, "File is not valid CSV");
  }
  const absent = columns.filter((name) => !header.includes(name));
  if (absent.length) return void report(1, `Missing column: ${absent.join(", ")}`);
  if (!records.length) return void report(1, "File has no data rows");
  for (const { record, info } of records) each(record, info.lines, (cause) => report(info.lines, cause));
}

/** Records the first line of each key and reports any repeat. */
function unique(seen: Map<string, number>, key: string, label: string, line: number, fail: Fail): void {
  if (!key.trim()) return fail(`${label} is empty`);
  const first = seen.get(key);
  if (first === undefined) seen.set(key, line);
  else fail(`${label} ${key.replace("\u0000", " / ")} repeats line ${first}`);
}

function toBoolean(row: Row, column: string, fail: Fail): boolean {
  if (row[column] !== "True" && row[column] !== "False") fail(`${column} must be True or False`);
  return row[column] === "True";
}

function toPositiveInteger(value: string | undefined, column: string, fail: Fail): number {
  if (!/^[1-9]\d*$/.test(value ?? "")) fail(`${column} must be a positive whole number`);
  return Number(value);
}

function toField(row: Row, fail: Fail): PolicyField {
  const base = { id: row.field_id!, prompt: row.prompt!.trim() };
  if (!base.prompt) fail("prompt is empty");
  const constraint = row.constraint!;
  switch (row.type) {
    case "text":
    case "boolean":
      return { ...base, type: row.type };
    case "integer": {
      const range = INTEGER_RANGE.exec(constraint);
      const [min, max] = [Number(range?.[1]), Number(range?.[2])];
      if (!range || min > max) fail("integer constraint must be min..max");
      return { ...base, type: "integer", min, max };
    }
    case "enum": {
      const choices = constraint.split("|");
      if (choices.some((c) => !c.trim()) || new Set(choices).size !== choices.length)
        fail("enum constraint must list distinct choices");
      return { ...base, type: "enum", choices };
    }
    default:
      fail("type must be text, integer, boolean or enum");
      return { ...base, type: "text" };
  }
}

export function parsePolicySnapshot(version: number, files: PolicyFiles): PolicyParseResult {
  const errors: PolicyError[] = [];
  const departments = new Map<string, PolicyDepartment>();
  const categories = new Map<string, PolicyCategory>();
  const fields = new Map<string, PolicyField>();
  const localRules = new Map<string, LocalRule>();

  const departmentLines = new Map<string, number>();
  const webhookLines = new Map<string, number>();
  readRows(
    "department_directory.csv",
    files.departments,
    [
      "department_id",
      "department_name",
      "service_scope",
      "jurisdiction_type",
      "jurisdiction_mapping",
      "contact_email_demo",
      "contact_channel",
      "mock_webhook_id",
      "is_real_contact",
    ],
    errors,
    (row, line, fail) => {
      const id = row.department_id!;
      unique(departmentLines, id, "department_id", line, fail);
      unique(webhookLines, row.mock_webhook_id!, "mock_webhook_id", line, fail);
      if (toBoolean(row, "is_real_contact", fail)) fail("Only mock contacts are allowed");
      departments.set(id, { id, name: row.department_name!, mockWebhookId: row.mock_webhook_id! });
    },
  );

  if (version >= 2) {
    const fieldLines = new Map<string, number>();
    readRows("fields.csv", files.fields, ["field_id", "prompt", "type", "constraint"], errors, (row, line, fail) => {
      unique(fieldLines, row.field_id!, "field_id", line, fail);
      fields.set(row.field_id!, toField(row, fail));
    });
  }

  const categoryLines = new Map<string, number>();
  readRows(
    "grievance_category_master.csv",
    files.categories,
    [
      "category_id",
      "category",
      "subcategory",
      "responsible_department_id",
      "responsible_department",
      "default_assignee",
      "policy_note",
      "sla_days",
      "sensitive",
      "identity_hiding",
      "default_priority",
      "auto_resolution_allowed",
      ...(version >= 2 ? ["required_fields"] : []),
      ...(version >= 3 ? ["evidence_mode"] : []),
      ...(version >= 4 ? ["escalation_hours"] : []),
    ],
    errors,
    (row, line, fail) => {
      const id = row.category_id!;
      unique(categoryLines, id, "category_id", line, fail);
      const departmentId = row.responsible_department_id!;
      if (!departments.has(departmentId)) fail(`${id} references unknown department ${departmentId}`);
      const sensitive = toBoolean(row, "sensitive", fail);
      const identityHiding = toBoolean(row, "identity_hiding", fail);
      const autoResolutionAllowed = toBoolean(row, "auto_resolution_allowed", fail);
      if (autoResolutionAllowed && (sensitive || identityHiding))
        fail(`${id} permits auto-resolution of a protected category`);
      if (!PRIORITIES.includes(row.default_priority!)) fail("default_priority is not a known priority");

      const requiredFields = version >= 2 ? row.required_fields!.split("|").filter(Boolean) : [];
      for (const field of requiredFields)
        if (!fields.has(field)) fail(`${id} references unknown field ${field}`);

      let evidenceMode: EvidenceMode | null = null;
      if (version >= 3) {
        const mode = row.evidence_mode;
        if (mode === "before_after" || mode === "officer_note") evidenceMode = mode;
        else fail("evidence_mode must be before_after or officer_note");
      }

      let escalationHours = DEFAULT_ESCALATION_HOURS;
      if (version >= 4) {
        const hours = row.escalation_hours!.split("|");
        if (hours.length !== 2) fail("escalation_hours must be supervisor|senior hours");
        escalationHours = [
          toPositiveInteger(hours[0], "escalation_hours", fail),
          toPositiveInteger(hours[1], "escalation_hours", fail),
        ];
      }

      categories.set(id, {
        id,
        departmentId,
        assignee: row.default_assignee!,
        slaDays: toPositiveInteger(row.sla_days, "sla_days", fail),
        sensitive,
        identityHiding,
        autoResolutionAllowed,
        defaultPriority: row.default_priority!,
        requiredFields,
        evidenceMode,
        escalationHours,
      });
    },
  );

  if (version >= 2) {
    const ruleLines = new Map<string, number>();
    readRows(
      "local_rules.csv",
      files.localRules,
      ["category_id", "taluka", "department_id", "sla_days", "require_review"],
      errors,
      (row, line, fail) => {
        const [categoryId, taluka, departmentId] = [row.category_id!, row.taluka!, row.department_id!];
        const key = localRuleKey(categoryId, taluka);
        unique(ruleLines, key, "category_id / taluka", line, fail);
        if (!categories.has(categoryId)) fail(`Rule references unknown category ${categoryId}`);
        if (!TALUKAS.has(taluka)) fail("Rule references an unknown taluka");
        if (!departments.has(departmentId)) fail(`Rule references unknown department ${departmentId}`);
        localRules.set(key, {
          departmentId,
          slaDays: toPositiveInteger(row.sla_days, "sla_days", fail),
          requireReview: toBoolean(row, "require_review", fail),
        });
      },
    );
  }

  return errors.length
    ? { ok: false, errors }
    : { ok: true, snapshot: { version, departments, categories, fields, localRules } };
}
