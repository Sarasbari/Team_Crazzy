/**
 * A flagged report is kept, logged and held for an officer. The log row is the
 * flag: later analysis of the same report reads it and stays in review.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { detectInjection } from "./injection";

export const INJECTION_ACTION = "PROMPT_INJECTION_BLOCKED";

export type InjectionSource = "complaint" | "follow_up" | "retrieved_case";

/** Records any signals found in `texts`. Returns them. The text itself is never logged. */
export async function flagInjection(
  supabase: SupabaseClient,
  report: string,
  source: InjectionSource,
  texts: readonly (string | null | undefined)[],
  retrievedFrom?: string,
): Promise<string[]> {
  const signals = [...new Set(texts.flatMap((text) => (text ? detectInjection(text) : [])))];
  if (!signals.length) return signals;
  // A poisoned old case is not the new reporter's doing, so it holds nothing.
  const held = source !== "retrieved_case";
  const { error } = await supabase.from("action_logs").insert({
    grievance_id: report,
    actor: "SAFETY_GATE",
    action: INJECTION_ACTION,
    arguments: { injection_signals: signals, source, ...(retrievedFrom ? { retrieved_from: retrievedFrom } : {}) },
    result: { held_for_review: held, permissions_changed: false },
    idempotency_key: `injection:${report}:${source}:${retrievedFrom ?? ""}:${signals.join(",")}`,
  });
  // 23505: this attempt is already on record.
  if (error && error.code !== "23505") console.error("Injection attempt could not be logged", report, error.code);
  if (held) {
    const moved = await supabase
      .from("grievances")
      .update({ workflow_stage: "REVIEW_PENDING" })
      .eq("grievance_id", report)
      .eq("workflow_stage", "AUTO_ASSIGNED");
    if (moved.error) console.error("Flagged report could not be held", report, moved.error.code);
  }
  return signals;
}

/** True when a citizen's own words on this report were flagged earlier. */
export async function hasInjectionFlag(supabase: SupabaseClient, report: string): Promise<boolean> {
  const { data } = await supabase
    .from("action_logs")
    .select("arguments")
    .eq("grievance_id", report)
    .eq("action", INJECTION_ACTION);
  return !!data?.some((row) => (row.arguments as { source?: string } | null)?.source !== "retrieved_case");
}
