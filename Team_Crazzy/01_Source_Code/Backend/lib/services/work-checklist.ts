/**
 * The worker's ticks on the department's instructions, shared with that department.
 * Kept as append-only action log entries: only line numbers are stored, never typed text.
 */
import type { Desk, Row } from "@/components/resolution/model";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { CHECKLIST_ACTION, instructionLines, type Checklist } from "@/lib/engines/work-job";
import { resolutionRpc } from "./resolution";

const ACTIVE = new Set(["ALLOCATED", "STARTED", "BLOCKED", "RETURNED"]);

export interface ChecklistState extends Checklist {
  done: number[];
}

interface Entry {
  since: string;
  done: number[];
  job?: string | null;
  member?: string;
}

export interface ChecklistDeps {
  desk: (auth: string, report: string) => Promise<Desk>;
  latest: (report: string) => Promise<Entry | null>;
  insert: (entry: { report: string; arguments: Entry }) => Promise<void>;
}

const failed = (error: { code?: string; message: string }) =>
  Object.assign(new Error(error.message), { code: error.code });

const database: ChecklistDeps = {
  desk: (auth, report) =>
    resolutionRpc(auth, "list", { filter: "all", offset: 0, limit: 10, search: report }) as Promise<Desk>,
  async latest(report) {
    const { data, error } = await getSupabaseAdmin()
      .from("action_logs")
      .select("arguments")
      .eq("grievance_id", report)
      .eq("action", CHECKLIST_ACTION)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw failed(error);
    return (data?.[0]?.arguments as Entry | undefined) ?? null;
  },
  async insert(entry) {
    const { error } = await getSupabaseAdmin()
      .from("action_logs")
      .insert({ grievance_id: entry.report, actor: "FIELD_WORKER", action: CHECKLIST_ACTION, arguments: entry.arguments });
    if (error) throw failed(error);
  },
};

const denied = () => Object.assign(new Error("Not available"), { code: "42501" });

/** The case as this member's own queue returns it, for the named roles only. */
async function staffCase(auth: string, report: string, roles: readonly string[], deps: ChecklistDeps) {
  const desk = await deps.desk(auth, report);
  const row: Row | undefined = desk.cases.find((item) => item.report === report);
  if (!row || !roles.includes(desk.role)) throw denied();
  return { desk, row };
}

const inRange = (done: readonly number[], length: number) =>
  [...new Set(done)].filter((index) => index >= 0 && index < length).sort((a, b) => a - b);

export async function readChecklist(auth: string, report: string, deps: ChecklistDeps = database): Promise<ChecklistState> {
  const { row } = await staffCase(auth, report, ["worker", "department"], deps);
  const list = instructionLines(row.instructions);
  const entry = list.lines.length ? await deps.latest(report) : null;
  return { ...list, done: entry?.since === list.since ? inRange(entry.done, list.lines.length) : [] };
}

export async function saveChecklist(
  auth: string,
  report: string,
  since: string,
  done: readonly number[],
  deps: ChecklistDeps = database,
): Promise<ChecklistState> {
  const { desk, row } = await staffCase(auth, report, ["worker"], deps);
  if (row.worker !== desk.member || !ACTIVE.has(row.stage)) throw denied();
  const list = instructionLines(row.instructions);
  if (list.since !== since) throw Object.assign(new Error("Instructions changed"), { code: "40001" });
  const ticked = inRange(done, list.lines.length);
  await deps.insert({ report, arguments: { since, done: ticked, job: row.job, member: desk.member } });
  return { ...list, done: ticked };
}
