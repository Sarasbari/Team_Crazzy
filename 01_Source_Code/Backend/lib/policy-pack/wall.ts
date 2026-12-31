/** Server side of the rule book's wall: what is, what changed, verify and rewind. */
import { readFileSync } from "node:fs";
import path from "node:path";

import { dataDir } from "@/lib/data-dir";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { activatePolicy, type ActivationResult } from "./activate";
import { readPolicyFiles } from "./files";
import { gateway } from "./gateway";
import { parsePolicySnapshot, type PolicySnapshot } from "./parse";
import { fromDecisions, standing, storedSnapshot, verifyCases, type CaseState, type DecisionRow, type Tile, type Verification } from "./proof";

interface Stored {
  open: CaseState[];
  finished: string[];
  outside: number;
  lastUpdate: DecisionRow[];
  rewindTo: number | null;
}

export interface RuleWall {
  version: number;
  tiles: Tile[];
  /** Resolved and closed reports. An update never touches them. */
  finished: string[];
  /** Open reports no rule can reach yet: no category or taluka. */
  outside: number;
  names: Record<string, string>;
  /** True when the tiles carry the last update's before and after. */
  proof: boolean;
  rewindTo: number | null;
}

export interface Rewound {
  version: number;
  restored: number;
  /** Reports worked on since the update, which were left as they are. */
  kept: string[];
}

/** Department names and intake questions, by ID. */
export const namesIn = (snapshot: PolicySnapshot): Record<string, string> =>
  Object.fromEntries([
    ...[...snapshot.departments.values()].map((d) => [d.id, d.name]),
    ...[...snapshot.fields.values()].map((f) => [f.id, f.prompt]),
  ]);

export const caseState = (): Promise<Stored> => gateway.rpc<Stored>("policy_case_state", {});

async function activeVersion(): Promise<number> {
  const { data, error } = await getSupabaseAdmin().from("policy_state").select("version").maybeSingle();
  if (error) throw new Error("The active version could not be read");
  return data?.version ?? 1;
}

/** The rules in force as they were stored, or the bundled files before any update. */
export async function activeSnapshot(version: number): Promise<PolicySnapshot> {
  const { data, error } = await getSupabaseAdmin().from("policy_versions").select("snapshot").eq("version", version).maybeSingle();
  if (error) throw new Error("The active rules could not be read");
  if (data) return storedSnapshot(data.snapshot);
  const bundled = parsePolicySnapshot(version, readPolicyFiles(dataDir(), version));
  if (!bundled.ok) throw new Error(`The V${version} files are unreadable`);
  return bundled.snapshot;
}

export async function ruleWall(): Promise<RuleWall> {
  const [version, state] = await Promise.all([activeVersion(), caseState()]);
  const snapshot = await activeSnapshot(version);
  const decided = fromDecisions(state.lastUpdate, snapshot, state.open);
  const known = new Set(decided.map((tile) => tile.report));
  return {
    version,
    // Reports filed after the update have no before and after of their own.
    tiles: [...decided, ...state.open.filter((c) => !known.has(c.report)).map((c) => standing(snapshot, c))],
    finished: state.finished.filter((report) => !known.has(report)),
    outside: state.outside,
    names: namesIn(snapshot),
    proof: decided.length > 0,
    rewindTo: state.rewindTo,
  };
}

export async function verifyPolicy(): Promise<Verification & { version: number }> {
  const [version, state] = await Promise.all([activeVersion(), caseState()]);
  const held = new Set(state.lastUpdate.filter((d) => d.held).map((d) => d.report));
  return { version, ...verifyCases(await activeSnapshot(version), state.open, held) };
}

export const rewindPolicy = (actor: string): Promise<Rewound> => gateway.rpc<Rewound>("policy_rewind", { p_actor: actor });

/** The organizers' broken V3 file, to show that a bad update changes nothing. */
export async function tryBrokenUpdate(actor: string): Promise<ActivationResult> {
  const files = {
    ...readPolicyFiles(dataDir(), 3),
    categories: readFileSync(path.join(dataDir(), "invalid_V3", "unknown_department.csv"), "utf8"),
  };
  // Never let a sample that happens to be valid change live reports.
  if (parsePolicySnapshot(3, files).ok) throw new Error("The broken sample was not rejected");
  return activatePolicy(gateway, { version: 3, files, actor });
}
