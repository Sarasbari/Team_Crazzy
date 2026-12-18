import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
export async function resolutionCatalog() {
  const catalog = async (name: string) =>
    parse(await readFile("data/" + name + ".csv"), {
      columns: true,
      bom: true,
      skip_empty_lines: true,
    }) as Record<string, string>[];
  const departments = (await catalog("department_directory")).map((d) => ({
    id: d.department_id!,
    name: d.department_name!,
  }));
  const categories = (await catalog("grievance_category_master")).map((c) => ({
    id: c.category_id!,
    name: c.subcategory!,
    department: c.responsible_department_id!,
    days: c.sla_days!,
  }));
  return { categories, departments };
}
