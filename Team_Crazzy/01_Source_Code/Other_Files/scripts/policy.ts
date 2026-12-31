/**
 * Administrator commands for versioned policy. Without --apply nothing connects
 * to the database: the command only validates and says what it would target.
 *
 *   npm run policy -- activate 2 [--master <bad master csv>] [--apply]
 *   npm run policy -- reset [--apply]
 *   npm run policy -- mark GRV-00801 [--submitted 2026-12-28] [--answers <json file>] [--apply]
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";
import { activatePolicy, type PolicyGateway } from "../../Backend/lib/policy-pack/activate";
import { readPolicyFiles } from "../../Backend/lib/policy-pack/files";
import { parsePolicySnapshot, type PolicyFiles } from "../../Backend/lib/policy-pack/parse";
import { loadLocalEnv } from "./lib/env";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    apply: { type: "boolean", default: false },
    data: { type: "string", default: "Database/data" },
    actor: { type: "string", default: "policy-cli" },
    master: { type: "string" },
    submitted: { type: "string" },
    answers: { type: "string" },
  },
});
const [command, argument] = positionals;

const say = (line: string): void => void process.stdout.write(line + "\n");

const gateway: PolicyGateway = {
  async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await getSupabaseAdmin().rpc(fn, args);
    if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code });
    return data as T;
  },
};

function target(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url ? new URL(url).host : "no database configured";
}

async function activate(version: number, reset: boolean): Promise<void> {
  const files: PolicyFiles = {
    ...readPolicyFiles(values.data, version),
    ...(values.master ? { categories: readFileSync(values.master, "utf8") } : {}),
  };
  if (!values.apply) {
    const parsed = parsePolicySnapshot(version, files);
    if (!parsed.ok) {
      for (const e of parsed.errors) say(`${e.file} line ${e.row}: ${e.cause}`);
      process.exitCode = 1;
      return say("Would be rejected. Nothing was sent.");
    }
    return say(`V${version} is valid. Add --apply to activate it on ${target()}.`);
  }
  const result = await activatePolicy(gateway, { version, files, actor: values.actor, reset });
  say(`${result.outcome} V${version} on ${target()}; ${result.casesChanged} demo case(s) changed`);
  for (const e of result.errors) say(`  ${e.file} line ${e.row}: ${e.cause}`);
  for (const h of result.held) say(`  held ${h.report}: ${h.reason}`);
  if (result.keptCategories.length) say(`  still referenced, kept: ${result.keptCategories.join(", ")}`);
  if (result.outcome === "REJECTED") process.exitCode = 1;
}

async function mark(report: string): Promise<void> {
  const answers: unknown = values.answers ? JSON.parse(readFileSync(values.answers, "utf8")) : {};
  if (!values.apply) return say(`Would mark ${report} as a demo case on ${target()}. Add --apply.`);
  await gateway.rpc("policy_mark_demo_case", {
    p_report: report,
    p_answers: answers,
    p_submitted_on: values.submitted ?? null,
  });
  say(`${report} is now a demo case on ${target()}`);
}

async function main(): Promise<void> {
  loadLocalEnv();
  const version = Number(argument);
  if (command === "activate" && Number.isInteger(version) && version >= 1) return activate(version, false);
  if (command === "reset") return activate(1, true);
  if (command === "mark" && argument) return mark(argument);
  say("Usage: npm run policy -- activate <version> | reset | mark <report>  [--apply]");
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  say(error instanceof Error ? error.message : "Policy command failed");
  process.exitCode = 1;
});
