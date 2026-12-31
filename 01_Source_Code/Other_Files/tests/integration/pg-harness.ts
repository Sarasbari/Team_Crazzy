/**
 * Real-Postgres harness for NivaranOS SQL integration tests.
 *
 * Uses PGlite (PostgreSQL compiled to WASM) so the suite runs with no Docker,
 * no local `postgres` binary, and no network. It loads the actual migrations
 * from `Database/supabase/migrations`, so the tests exercise the shipped DDL/RPCs rather
 * than a hand-written copy.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "Database", "supabase", "migrations");

/**
 * Migrations that require PostgreSQL extensions not bundled in PGlite WASM.
 * Must be executed on disposable PostgreSQL / Supabase CI — never silently skipped as passing.
 */
export const EXTENSION_ONLY_MIGRATIONS = [
  "Database/supabase/migrations_pg_extensions/202612230101_ext_postgis.sql",
] as const;

export const EMBEDDING_DIMS = 768;

export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector, pgcrypto, pg_trgm } });
  await db.waitReady;
  return db;
}

/** Apply every migration in filename order. Safe to call twice (idempotency test). */
export async function applyAllMigrations(db: PGlite): Promise<string[]> {
  // Supabase pre-creates these roles; migration 0003 references them in policies.
  await createSupabaseRoles(db);

  const files = (await readdir(MIGRATIONS_DIR))
    .filter((name) => name.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    await db.exec(sql);
  }
  return files;
}

/** Create the Supabase API roles (no table grants yet). */
export async function createSupabaseRoles(db: PGlite): Promise<void> {
  await db.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN NOINHERIT;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOINHERIT;
      END IF;
    END $$;
  `);
}

/**
 * Mirror Supabase's default privileges: `anon`/`authenticated` may touch public
 * tables, and RLS is what actually withholds rows. Without the grants, a test
 * would pass on "permission denied" instead of proving the policy works.
 */
export async function grantSupabasePrivileges(db: PGlite): Promise<void> {
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
  `);
}

/** Unit vector at `index`, so cosine similarity between different indices is 0. */
export function vecAt(index: number): number[] {
  const values = new Array<number>(EMBEDDING_DIMS).fill(0);
  values[index] = 1;
  return values;
}

export function toVectorLiteral(values: readonly number[]): string {
  return JSON.stringify(values);
}

export interface DepartmentFixture {
  department_id: string;
  department_name: string;
  service_scope: string;
  jurisdiction_type: string;
  jurisdiction_mapping: string;
  contact_email_demo: string;
  contact_channel: string;
  mock_webhook_id: string;
  is_real_contact: boolean;
  notes: string | null;
}

export async function insertDepartment(
  db: PGlite,
  overrides: Partial<DepartmentFixture> & { department_id: string }
): Promise<DepartmentFixture> {
  const row: DepartmentFixture = {
    department_name: `Test Department ${overrides.department_id}`,
    service_scope: "Integration test scope",
    jurisdiction_type: "URBAN",
    jurisdiction_mapping: "Nanded",
    contact_email_demo: "test@example.gov.in",
    contact_channel: "EMAIL",
    mock_webhook_id: `MOCK-WEBHOOK-${overrides.department_id}`,
    is_real_contact: false,
    notes: null,
    ...overrides,
  };

  await db.query(
    `insert into departments (
       department_id, department_name, service_scope, jurisdiction_type,
       jurisdiction_mapping, contact_email_demo, contact_channel,
       mock_webhook_id, is_real_contact, notes
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      row.department_id,
      row.department_name,
      row.service_scope,
      row.jurisdiction_type,
      row.jurisdiction_mapping,
      row.contact_email_demo,
      row.contact_channel,
      row.mock_webhook_id,
      row.is_real_contact,
      row.notes,
    ]
  );
  return row;
}

export interface CategoryFixture {
  category_id: string;
  category: string;
  subcategory: string;
  responsible_department_id: string;
  responsible_department: string;
  default_assignee: string;
  sla_days: number;
  sensitive: boolean;
  identity_hiding: boolean;
  default_priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  auto_resolution_allowed: boolean;
  policy_note: string;
}

export async function insertCategory(
  db: PGlite,
  overrides: Partial<CategoryFixture> & {
    category_id: string;
    responsible_department_id: string;
  }
): Promise<CategoryFixture> {
  const row: CategoryFixture = {
    category: "Water Leakage",
    subcategory: "Pipeline",
    responsible_department: `Test Department ${overrides.responsible_department_id}`,
    default_assignee: "Assistant Engineer",
    sla_days: 3,
    sensitive: false,
    identity_hiding: false,
    default_priority: "HIGH",
    auto_resolution_allowed: true,
    policy_note: "Integration fixture",
    ...overrides,
  };

  await db.query(
    `insert into category_master (
       category_id, category, subcategory, responsible_department_id,
       responsible_department, default_assignee, sla_days, sensitive,
       identity_hiding, default_priority, auto_resolution_allowed, policy_note
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      row.category_id,
      row.category,
      row.subcategory,
      row.responsible_department_id,
      row.responsible_department,
      row.default_assignee,
      row.sla_days,
      row.sensitive,
      row.identity_hiding,
      row.default_priority,
      row.auto_resolution_allowed,
      row.policy_note,
    ]
  );
  return row;
}

export type GrievanceStatus = "Submitted" | "In Progress" | "Resolved" | "Closed";

export interface GrievanceFixture {
  id?: string;
  text?: string;
  categoryId?: string | null;
  category?: string | null;
  subcategory?: string | null;
  departmentId?: string | null;
  taluka?: string | null;
  locality?: string | null;
  submissionDate?: string;
  resolutionDate?: string | null;
  status?: GrievanceStatus;
  workflowStage?: string;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
  slaDays?: number | null;
  sensitive?: boolean;
  identityHiding?: boolean;
  dataOrigin?: "SYNTHETIC_DEMO" | "LIVE";
  embedding?: readonly number[] | null;
}

export async function insertGrievance(
  db: PGlite,
  fixture: GrievanceFixture = {}
): Promise<string> {
  const row = {
    text: fixture.text ?? "Test complaint about a leaking pipeline.",
    categoryId: fixture.categoryId ?? null,
    category: fixture.category ?? null,
    subcategory: fixture.subcategory ?? null,
    departmentId: fixture.departmentId ?? null,
    taluka: fixture.taluka ?? null,
    locality: fixture.locality ?? null,
    submissionDate: fixture.submissionDate ?? "2026-12-01",
    resolutionDate: fixture.resolutionDate ?? null,
    status: fixture.status ?? "Submitted",
    workflowStage: fixture.workflowStage ?? "ANALYSIS_PENDING",
    priority: fixture.priority ?? null,
    slaDays: fixture.slaDays ?? null,
    sensitive: fixture.sensitive ?? false,
    identityHiding: fixture.identityHiding ?? false,
    dataOrigin: fixture.dataOrigin ?? "LIVE",
    embedding: fixture.embedding ? toVectorLiteral(fixture.embedding) : null,
  };

  const columns = [
    "complaint_text",
    "category_id",
    "category",
    "subcategory",
    "department_id",
    "normalized_taluka",
    "normalized_locality",
    "submission_date",
    "resolution_date",
    "status",
    "workflow_stage",
    "priority",
    "sla_days",
    "sensitive",
    "identity_hiding",
    "data_origin",
    "embedding",
  ];
  const values: unknown[] = [
    row.text,
    row.categoryId,
    row.category,
    row.subcategory,
    row.departmentId,
    row.taluka,
    row.locality,
    row.submissionDate,
    row.resolutionDate,
    row.status,
    row.workflowStage,
    row.priority,
    row.slaDays,
    row.sensitive,
    row.identityHiding,
    row.dataOrigin,
    row.embedding,
  ];

  if (fixture.id) {
    columns.unshift("grievance_id");
    values.unshift(fixture.id);
  }

  const placeholders = columns
    .map((_, index) => `$${index + 1}`)
    .map((token, index) => (columns[index] === "embedding" ? `${token}::vector` : token))
    .join(",");

  const result = await db.query<{ grievance_id: string }>(
    `insert into grievances (${columns.join(",")}) values (${placeholders})
     returning grievance_id`,
    values
  );

  return result.rows[0]!.grievance_id;
}

export interface AssignTxRow {
  grievance_id: string;
  department_id: string;
  workflow_stage: string;
  status: string;
  audit_id: string;
  outbox_id: string;
  mock_webhook_id: string;
  outbox_status: string;
  deduplicated: boolean;
}

export async function callAssignTx(
  db: PGlite,
  params: {
    grievanceId: string;
    departmentId: string;
    idempotencyKey: string;
    actor?: string;
    workflowStage?: string;
    newStatus?: string;
    note?: string | null;
  }
): Promise<AssignTxRow> {
  const result = await db.query<AssignTxRow>(
    `select * from assign_grievance_tx($1,$2,$3,$4,$5,$6,$7)`,
    [
      params.grievanceId,
      params.departmentId,
      params.actor ?? "OFFICER_TEST",
      params.workflowStage ?? "HUMAN_ASSIGNED",
      params.newStatus ?? "In Progress",
      params.idempotencyKey,
      params.note ?? null,
    ]
  );
  return result.rows[0]!;
}

export async function countRows(
  db: PGlite,
  table: string,
  where = "",
  params: unknown[] = []
): Promise<number> {
  const allowed = new Set([
    "grievances",
    "action_logs",
    "notification_outbox",
    "webhook_deliveries",
    "incident_groups",
    "incident_members",
  ]);
  if (!allowed.has(table)) throw new Error(`Unexpected table ${table}`);

  const result = await db.query<{ count: number }>(
    `select count(*)::int as count from ${table} ${where}`,
    params
  );
  return result.rows[0]!.count;
}
