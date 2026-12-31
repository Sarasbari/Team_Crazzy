/** Server side of the administrator's policy screen. */
import { existsSync } from "node:fs";
import path from "node:path";

import { getSupabaseAdmin } from "@/lib/db/supabase";
import { activatePolicy, type ActivationResult } from "./activate";
import { readPolicyFiles } from "./files";
import { gateway } from "./gateway";
import { parsePolicySnapshot, type PolicyError, type PolicyFiles } from "./parse";
import { previewChanges, type PolicyPreview } from "./preview";
import { rehearse, type Tile } from "./proof";
import { activeSnapshot, caseState, namesIn } from "./wall";
import { dataDir } from "@/lib/data-dir";

export interface PolicyOverview {
  installed: boolean;
  version: number;
  available: number[];
  log: { id: number; version: number; outcome: string; actor: string; errors: PolicyError[]; cases_changed: number; created_at: string }[];
  decisions: {
    id: number;
    report: string;
    version: number;
    held: string | null;
    decision: { departmentId: string; dueOn: string; reviewReasons: string[] } | null;
    previous: { department: string | null; dueAt: string | null };
  }[];
}

const available = () =>
  [1, 2, 3, 4, 5, 6].filter((v) =>
    existsSync(path.join(dataDir(), v === 1 ? "" : `V${v}`, "grievance_category_master.csv")),
  );

/** The bundled version, with any uploaded file taking the bundled file's place. */
function filesFor(version: number, uploaded: Partial<PolicyFiles>): PolicyFiles {
  return { ...readPolicyFiles(dataDir(), version), ...uploaded };
}

export async function policyOverview(): Promise<PolicyOverview> {
  const supabase = getSupabaseAdmin();
  const [state, log, decisions] = await Promise.all([
    supabase.from("policy_state").select("version").maybeSingle(),
    supabase.from("policy_log").select("id,version,outcome,actor,errors,cases_changed,created_at").order("id", { ascending: false }).limit(10),
    supabase.from("policy_decisions").select("id,report,version,held,decision,previous").order("id", { ascending: false }).limit(20),
  ]);
  return {
    installed: !state.error && !!state.data,
    version: state.data?.version ?? 1,
    available: available(),
    log: (log.data ?? []) as PolicyOverview["log"],
    decisions: (decisions.data ?? []) as PolicyOverview["decisions"],
  };
}

export interface PolicyCheck {
  errors: PolicyError[];
  preview: PolicyPreview | null;
  /** Department names and questions in the checked version, including ones not yet in force. */
  names?: Record<string, string>;
  /** Intake questions citizens would be asked that they are not asked today. */
  questions?: string[];
  /** What each open report would look like. Nothing is written to find out. */
  tiles?: Tile[];
}

export async function previewPolicy(version: number, uploaded: Partial<PolicyFiles>): Promise<PolicyCheck> {
  const next = parsePolicySnapshot(version, filesFor(version, uploaded));
  if (!next.ok) return { errors: next.errors, preview: null };
  const state = await caseState();
  const current = await activeSnapshot((await policyOverview()).version);
  return {
    errors: [],
    names: namesIn(next.snapshot),
    questions: [...next.snapshot.fields.values()].filter((f) => !current.fields.has(f.id)).map((f) => f.prompt),
    preview: previewChanges(current, next.snapshot, state.open),
    tiles: rehearse(next.snapshot, state.open),
  };
}

export function applyPolicy(
  version: number,
  uploaded: Partial<PolicyFiles>,
  actor: string,
  reset: boolean,
): Promise<ActivationResult> {
  // A reset always returns to the bundled originals.
  const files = reset ? readPolicyFiles(dataDir(), 1) : filesFor(version, uploaded);
  return activatePolicy(gateway, { version: reset ? 1 : version, files, actor, reset });
}

export async function markDemoCase(report: string, submittedOn: string | null): Promise<void> {
  await gateway.rpc("policy_mark_demo_case", { p_report: report, p_answers: {}, p_submitted_on: submittedOn });
}
