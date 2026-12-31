/**
 * Validates a whole pack, decides every open demo case under it, then hands both
 * to `policy_activate`, which applies everything or nothing.
 */
import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";

import { evaluatePolicyCase, type PolicyDecision } from "./evaluate";
import { parsePolicySnapshot, type PolicyError, type PolicyFiles, type PolicySnapshot } from "./parse";

/** Calls a database function by name. Implementations throw errors that carry the SQLSTATE `code`. */
export interface PolicyGateway {
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>;
}

export interface ActivationRequest {
  version: number;
  files: PolicyFiles;
  actor: string;
  /** Rehearsal only: allows returning to an older version. */
  reset?: boolean;
}

export interface ActivationResult {
  outcome: "ACTIVATED" | "UNCHANGED" | "REJECTED" | "RESET";
  errors: PolicyError[];
  casesChanged: number;
  held: { report: string; reason: string }[];
  keptCategories: string[];
}

interface OpenCase {
  report: string;
  categoryId: string;
  taluka: string;
  submittedOn: string;
  answers: Record<string, unknown>;
}

const EMPTY = { errors: [], casesChanged: 0, held: [], keptCategories: [] };

const rawRows = (text: string): Record<string, string>[] =>
  parse(text, { bom: true, columns: true, skip_empty_lines: true });

function hashFiles(files: PolicyFiles): string {
  const parts = [files.departments, files.categories, files.fields ?? "", files.localRules ?? ""];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function toJson(snapshot: PolicySnapshot) {
  return {
    version: snapshot.version,
    departments: [...snapshot.departments.values()],
    categories: [...snapshot.categories.values()],
    fields: [...snapshot.fields.values()],
    localRules: [...snapshot.localRules].map(([key, rule]) => {
      const [categoryId, taluka] = key.split("\u0000");
      return { categoryId, taluka, ...rule };
    }),
  };
}

/** A category missing from the target version leaves that case as it is. */
function decide(snapshot: PolicySnapshot, open: OpenCase): PolicyDecision | null {
  return snapshot.categories.has(open.categoryId) ? evaluatePolicyCase(snapshot, open) : null;
}

export async function activatePolicy(gateway: PolicyGateway, request: ActivationRequest): Promise<ActivationResult> {
  const { version, files, actor, reset = false } = request;
  const parsed = parsePolicySnapshot(version, files);
  if (!parsed.ok) {
    await gateway.rpc("policy_log_rejection", { p_version: version, p_actor: actor, p_errors: parsed.errors });
    return { ...EMPTY, outcome: "REJECTED", errors: parsed.errors };
  }

  const open = await gateway.rpc<OpenCase[]>("policy_open_cases", {});
  const result = await gateway.rpc<Partial<ActivationResult> & Pick<ActivationResult, "outcome">>("policy_activate", {
    p_input: {
      version,
      hash: hashFiles(files),
      actor,
      reset,
      departments: rawRows(files.departments),
      categories: rawRows(files.categories),
      snapshot: toJson(parsed.snapshot),
      cases: open.map((item) => ({ ...item, decision: decide(parsed.snapshot, item) })),
    },
  });
  return { ...EMPTY, ...result };
}
