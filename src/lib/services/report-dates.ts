import { getSupabaseAdmin } from "@/lib/db/supabase";

export interface ReportDates {
  /** Day the citizen reported it. */
  reported?: string;
  /** Day it was resolved, when the report records one. */
  resolved?: string | null;
}

const PAGE = 1000;

/**
 * Adds each report's own dates. A case only records when it was loaded, which for
 * imported history is not when the citizen complained. Rows come back unchanged
 * if the dates cannot be read.
 */
export async function withReportDates<T extends { id: string }>(items: readonly T[]): Promise<(T & ReportDates)[]> {
  const dates = new Map<string, ReportDates>();
  try {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await getSupabaseAdmin()
        .from("grievances")
        .select("grievance_id,submission_date,resolution_date")
        .order("grievance_id")
        .range(from, from + PAGE - 1);
      if (error) return [...items];
      for (const row of data) {
        dates.set(row.grievance_id as string, {
          reported: (row.submission_date as string | null) ?? undefined,
          resolved: row.resolution_date as string | null,
        });
      }
      if (data.length < PAGE) break;
    }
  } catch {
    return [...items];
  }
  return items.map((item) => ({ ...item, ...dates.get(item.id) }));
}
