import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import type { HistoricalReport } from "@/lib/officer-history";
import { dataDir } from "@/lib/data-dir";

type Row = Record<string, string>;
function csv(text: string): Row[] {
  return parse(text, { columns: true, bom: true, skip_empty_lines: true });
}

// Only publish the fields used by the archive. Never return source CSV rows.
export function projectHistory(history: string, directory: string): HistoricalReport[] {
  const names = new Map(
    csv(directory).map((d) => [d.department_id, d.department_name?.replace(/ Department$/, "")])
  );
  const reports: HistoricalReport[] = [];
  for (const r of csv(history)) {
    if (
      r.data_origin !== "SYNTHETIC_DEMO" ||
      r.sensitive !== "False" ||
      r.identity_hiding !== "False"
    )
      continue;
    const department = names.get(r.department_id);
    const { grievance_id: id, broad_location_taluka: area, submission_date: submitted, status } = r;
    const target = Number(r.sla_days);
    if (!department || !id || !area || !submitted || !status || !(target > 0)) continue;
    const days = r.resolution_date
      ? (Date.parse(r.resolution_date) - Date.parse(submitted)) / 86400000
      : null;
    if (days !== null && (!Number.isFinite(days) || days < 0)) continue;
    reports.push({ id, area, department, submitted, status, days, target });
  }
  return reports.sort((a, b) => b.submitted.localeCompare(a.submitted));
}

export async function readHistory() {
  const [rows, departments] = await Promise.all([
    readFile(join(dataDir(), "mock_grievance_history.csv"), "utf8"),
    readFile(join(dataDir(), "department_directory.csv"), "utf8"),
  ]);
  return projectHistory(rows, departments);
}
