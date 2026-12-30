/** Numbers behind the Collector's graphs. Pure: no clock, database or screen access. */

export interface OverviewRow {
  stage: string;
  department: string | null;
  area: string | null;
  /** Day the citizen reported it, YYYY-MM-DD. */
  reported: string;
  /** Day the work was resolved or closed, when it was. */
  solved: string | null;
}

export const PHASES = ["waiting", "working", "checking", "closed"] as const;
export type Phase = (typeof PHASES)[number];

const WORKING: ReadonlySet<string> = new Set(["STARTED", "BLOCKED", "QUALITY", "RETURNED", "INSPECTION"]);
const CHECKING: ReadonlySet<string> = new Set(["VERIFY", "RESPONSE", "DISPUTED", "APPEAL"]);

/** Where a case stands, in four words a citizen would use. */
export function phaseOf(stage: string): Phase {
  if (stage === "CLOSED") return "closed";
  if (WORKING.has(stage)) return "working";
  if (CHECKING.has(stage)) return "checking";
  return "waiting";
}

const INDIA_OFFSET_MS = 19_800_000;

export function dayInIndia(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

export interface MonthFlow {
  /** YYYY-MM */
  month: string;
  came: number;
  solved: number;
}

/** Reports that arrived and were solved in each of the latest months, oldest first. */
export function monthlyFlow(rows: readonly OverviewRow[], now: number, months = 8): MonthFlow[] {
  const today = new Date(now + INDIA_OFFSET_MS);
  return Array.from({ length: months }, (_, index) => {
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (months - 1 - index), 1))
      .toISOString()
      .slice(0, 7);
    return {
      month,
      came: rows.filter((r) => r.reported.startsWith(month)).length,
      solved: rows.filter((r) => r.solved?.startsWith(month)).length,
    };
  });
}

export function talukaCounts(rows: readonly OverviewRow[]): { counts: ReadonlyMap<string, number>; unknown: number } {
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const { area } of rows) {
    if (area) counts.set(area, (counts.get(area) ?? 0) + 1);
    else unknown += 1;
  }
  return { counts, unknown };
}

export interface DepartmentLoad {
  department: string;
  /** Work finished, whether or not the case is closed yet. */
  done: number;
  open: number;
}

export function departmentLoad(rows: readonly OverviewRow[]): DepartmentLoad[] {
  const load = new Map<string, DepartmentLoad>();
  for (const { department, stage } of rows) {
    if (!department) continue;
    const entry = load.get(department) ?? { department, done: 0, open: 0 };
    const phase = phaseOf(stage);
    const finished = phase === "closed" || phase === "checking";
    load.set(department, {
      department,
      done: entry.done + (finished ? 1 : 0),
      open: entry.open + (finished ? 0 : 1),
    });
  }
  return [...load.values()].sort((a, b) => b.open - a.open || a.department.localeCompare(b.department));
}
