/** Demo only: makes one citizen report overdue, so the next scheduler run escalates it. */
import { loadLocalEnv } from "./lib/env";
import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";

loadLocalEnv();

const REASONS: Record<string, string> = {
  "23514":
    "Refused. The report must be citizen-filed, not protected, still open, have a case record, and be below the top level.",
  PGRST202: "This database does not have the command yet. Apply migration 202612310006 first.",
};

async function main(): Promise<void> {
  const report = process.argv[2]?.trim().toUpperCase() ?? "";
  if (!/^GRV-\d{5,}$/.test(report)) throw new Error("Usage: npm run demo:expire -- GRV-00810");

  const { error } = await getSupabaseAdmin().rpc("demo_expire_deadline", { p_report: report });
  if (error) throw new Error(REASONS[error.code] ?? `Failed: ${error.message}`);
  console.log(`${report} is now overdue. A running app escalates it at its next scheduler run.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Failed");
  process.exitCode = 1;
});
