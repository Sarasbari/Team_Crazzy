import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parse } from "csv-parse/sync";
import {
  OFFICIAL_STATUSES,
  PRIORITIES,
  type OfficialStatus,
  type Priority,
  type WorkflowStage,
} from "@/lib/constants/enums";
import { normalizeLocality, normalizeTaluka } from "@/lib/constants/nanded";
import { dataDir } from "@/lib/data-dir";

export interface DeptCsvRow {
  department_id: string;
  department_name: string;
  service_scope: string;
  jurisdiction_type: string;
  jurisdiction_mapping: string;
  contact_email_demo: string;
  contact_channel: string;
  mock_webhook_id: string;
  is_real_contact: string;
  notes: string;
}

export interface CategoryCsvRow {
  category_id: string;
  category: string;
  subcategory: string;
  responsible_department_id: string;
  responsible_department: string;
  default_assignee: string;
  sla_days: string;
  sensitive: string;
  identity_hiding: string;
  default_priority: string;
  auto_resolution_allowed: string;
  policy_note: string;
}

export interface HistoryCsvRow {
  grievance_id: string;
  complaint_text: string;
  category_id: string;
  category: string;
  subcategory: string;
  department_id: string;
  broad_location_taluka: string;
  broad_location_locality: string;
  submission_date: string;
  resolution_date: string;
  status: string;
  resolution_text: string;
  citizen_feedback: string;
  priority: string;
  sla_days: string;
  sensitive: string;
  identity_hiding: string;
  resolution_actor: string;
  ai_auto_closed: string;
  data_origin: string;
}

export type SeedCsvFilename =
  | "department_directory.csv"
  | "grievance_category_master.csv"
  | "mock_grievance_history.csv";

export function readSeedCsvRecords<T extends object>(
  filename: SeedCsvFilename
): T[] {
  const fullPath = path.join(dataDir(), filename);
  const raw = fs.readFileSync(fullPath, "utf8").replace(/^\uFEFF/, "");
  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as T[];
}

export function parseCsvBool(raw: string | undefined | null): boolean {
  if (!raw) return false;
  return raw.trim().toLowerCase() === "true";
}

export function parseCsvInt(raw: string | undefined | null): number {
  const n = Number.parseInt((raw ?? "").trim(), 10);
  if (Number.isNaN(n)) {
    throw new Error(`Invalid integer CSV value: "${raw}"`);
  }
  return n;
}

export function parseNullableStr(raw: string | undefined | null): string | null {
  const trimmed = (raw ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function assertStatus(val: string): OfficialStatus {
  if ((OFFICIAL_STATUSES as readonly string[]).includes(val)) {
    return val as OfficialStatus;
  }
  throw new Error(`Invalid status in CSV: ${val}`);
}

function assertPriority(val: string): Priority {
  if ((PRIORITIES as readonly string[]).includes(val)) {
    return val as Priority;
  }
  throw new Error(`Invalid priority in CSV: ${val}`);
}

function deriveSeedWorkflowStage(row: {
  status: OfficialStatus;
  sensitive: boolean;
  aiAutoClosed: boolean;
}): WorkflowStage {
  if (row.status === "Submitted") {
    return row.sensitive ? "REVIEW_PENDING" : "ACTION_PENDING";
  }
  if (row.aiAutoClosed) {
    return "AUTO_ASSIGNED";
  }
  return "HUMAN_ASSIGNED";
}

function computeDueAt(submissionDate: string, slaDays: number): string {
  const base = new Date(`${submissionDate}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + slaDays);
  return base.toISOString();
}

export function loadVerifiedSeedDataset() {
  const deptRows = readSeedCsvRecords<DeptCsvRow>("department_directory.csv");
  const catRows = readSeedCsvRecords<CategoryCsvRow>(
    "grievance_category_master.csv"
  );
  const historyRows = readSeedCsvRecords<HistoryCsvRow>(
    "mock_grievance_history.csv"
  );

  if (deptRows.length !== 20) {
    throw new Error(`Expected 20 departments, found ${deptRows.length}`);
  }
  if (catRows.length !== 30) {
    throw new Error(`Expected 30 categories, found ${catRows.length}`);
  }
  if (historyRows.length !== 800) {
    throw new Error(`Expected 800 history rows, found ${historyRows.length}`);
  }

  const departments = deptRows.map((r) => ({
    department_id: r.department_id,
    department_name: r.department_name,
    service_scope: r.service_scope,
    jurisdiction_type: r.jurisdiction_type,
    jurisdiction_mapping: r.jurisdiction_mapping,
    contact_email_demo: r.contact_email_demo,
    contact_channel: r.contact_channel,
    mock_webhook_id: r.mock_webhook_id,
    is_real_contact: parseCsvBool(r.is_real_contact),
    notes: parseNullableStr(r.notes),
  }));

  const categories = catRows.map((r) => ({
    category_id: r.category_id,
    category: r.category,
    subcategory: r.subcategory,
    responsible_department_id: r.responsible_department_id,
    responsible_department: r.responsible_department,
    default_assignee: r.default_assignee,
    sla_days: parseCsvInt(r.sla_days),
    sensitive: parseCsvBool(r.sensitive),
    identity_hiding: parseCsvBool(r.identity_hiding),
    default_priority: assertPriority(r.default_priority),
    auto_resolution_allowed: parseCsvBool(r.auto_resolution_allowed),
    policy_note: r.policy_note,
  }));

  const grievances = historyRows.map((r) => {
    const status = assertStatus(r.status);
    const priority = assertPriority(r.priority);
    const slaDays = parseCsvInt(r.sla_days);
    const sensitive = parseCsvBool(r.sensitive);
    const identityHiding = parseCsvBool(r.identity_hiding);
    const aiAutoClosed = parseCsvBool(r.ai_auto_closed);

    return {
      grievance_id: r.grievance_id,
      complaint_text: r.complaint_text,
      category_id: r.category_id,
      category: r.category,
      subcategory: r.subcategory,
      department_id: r.department_id,
      broad_location_taluka: parseNullableStr(r.broad_location_taluka),
      broad_location_locality: parseNullableStr(r.broad_location_locality),
      normalized_taluka: normalizeTaluka(r.broad_location_taluka),
      normalized_locality: normalizeLocality(r.broad_location_locality),
      submission_date: r.submission_date,
      resolution_date: parseNullableStr(r.resolution_date),
      status,
      workflow_stage: deriveSeedWorkflowStage({
        status,
        sensitive,
        aiAutoClosed,
      }),
      resolution_text: parseNullableStr(r.resolution_text),
      citizen_feedback: parseNullableStr(r.citizen_feedback),
      priority,
      sla_days: slaDays,
      due_at: computeDueAt(r.submission_date, slaDays),
      sensitive,
      identity_hiding: identityHiding,
      resolution_actor: r.resolution_actor || "NOT_RESOLVED",
      ai_auto_closed: aiAutoClosed,
      data_origin: "SYNTHETIC_DEMO" as const,
      language: "en-IN",
      summary_en: r.complaint_text,
    };
  });

  return { departments, categories, grievances };
}

export async function upsertVerifiedSeedDataset(
  supabase: SupabaseClient,
  dataset: ReturnType<typeof loadVerifiedSeedDataset>,
  onBatchSeeded?: (start: number, end: number, total: number) => void
): Promise<{
  departments_count: number;
  categories_count: number;
  synthetic_grievances_count: number;
  next_sequence_value: unknown;
}> {
  const { error: deptErr } = await supabase
    .from("departments")
    .upsert(dataset.departments, { onConflict: "department_id" });
  if (deptErr) throw new Error(`departments upsert failed: ${deptErr.message}`);

  const { error: catErr } = await supabase
    .from("category_master")
    .upsert(dataset.categories, { onConflict: "category_id" });
  if (catErr) throw new Error(`category_master upsert failed: ${catErr.message}`);

  const { error: aliasErr } = await supabase.from("locality_aliases").upsert(
    [
      { raw_locality: "Wazirabad", canonical_locality: "Vazirabad", taluka: "Nanded" },
      { raw_locality: "Vazirabad", canonical_locality: "Vazirabad", taluka: "Nanded" },
    ],
    { onConflict: "raw_locality" }
  );
  if (aliasErr) throw new Error(`locality_aliases upsert failed: ${aliasErr.message}`);

  const batchSize = 100;
  for (let i = 0; i < dataset.grievances.length; i += batchSize) {
    const batch = dataset.grievances.slice(i, i + batchSize);
    const { error: grvErr } = await supabase
      .from("grievances")
      .upsert(batch, { onConflict: "grievance_id" });
    if (grvErr) {
      throw new Error(
        `grievances batch ${i}..${i + batch.length} failed: ${grvErr.message}`
      );
    }
    onBatchSeeded?.(i + 1, i + batch.length, dataset.grievances.length);
  }

  const { data: nextSeq, error: seqErr } = await supabase.rpc("sync_grievance_sequence");
  if (seqErr) throw new Error(`sync_grievance_sequence failed: ${seqErr.message}`);

  return {
    departments_count: dataset.departments.length,
    categories_count: dataset.categories.length,
    synthetic_grievances_count: dataset.grievances.length,
    next_sequence_value: nextSeq,
  };
}
