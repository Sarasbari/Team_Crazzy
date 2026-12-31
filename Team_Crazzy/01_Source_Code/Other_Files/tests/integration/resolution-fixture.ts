import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { digest } from "@/lib/auth/receipt";
import { categories } from "./cleanup-fixture";
import {
  createTestDb,
  applyAllMigrations,
  insertCategory,
  insertDepartment,
  type DepartmentFixture,
} from "./pg-harness";

export async function resolutionFixture() {
  const db = await createTestDb();
  await applyAllMigrations(db);
  const departments: DepartmentFixture[] = parse(readFileSync("Database/data/department_directory.csv"), {
    columns: true,
    bom: true,
    skip_empty_lines: true,
  });
  for (const dept of departments) await insertDepartment(db, { ...dept, is_real_contact: false });
  for (const category of categories) await insertCategory(db, category);
  const members: { id: string; person: string; role: string; department: string | null }[] = [];
  const codes: Record<string, string> = {};
  async function add(person: string, role: string, department: string | null, clearance = false) {
    const id = randomUUID(),
      code = randomBytes(32).toString("hex");
    await db.query(
      "insert into resolution_members(id,person,role,department,district,credential,clearance) values($1,$2,$3,$4,'Nanded',$5,$6)",
      [id, person, role, department, digest(code), clearance],
    );
    members.push({ id, person, role, department });
    codes[id] = code;
  }
  await add("Mira", "officer", null, true);
  await add("Inspector", "officer", null);
  await add("Dev", "admin", null);
  await add("Asha", "admin", null);
  for (const dept of departments) {
    const d = dept.department_id;
    const clearance = ["D004", "D005", "D016", "D017", "D018"].includes(d);
    await add("Lead " + d, "department", d, clearance);
    await add("Crew " + d, "worker", d, clearance);
  }
  await add("Relief D003", "worker", "D003");
  async function rpc(auth: string, op: string, data: Record<string, unknown>) {
    const result = await db.query<{ result: Record<string, unknown> }>(
      "select resolution_workspace($1,$2,$3) result",
      [auth, op, JSON.stringify(data)],
    );
    return result.rows[0]!.result;
  }
  return { db, members, codes, rpc };
}
