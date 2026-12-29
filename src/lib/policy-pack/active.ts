/** Reads the active policy version. Both calls mean "no override" before any activation. */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { LocalRule } from "./parse";

/** PostgREST and Postgres codes for a function that is not installed. */
const NOT_INSTALLED = new Set(["PGRST202", "42883"]);

export async function activeLocalRule(
  supabase: SupabaseClient,
  categoryId: string,
  taluka: string,
): Promise<LocalRule | null> {
  if (typeof supabase.rpc !== "function") return null;
  const { data, error } = await supabase.rpc("policy_local_rule", { p_category: categoryId, p_taluka: taluka });
  if (error && !NOT_INSTALLED.has(error.code)) throw new Error("Local policy rules unavailable");
  const rule = data as LocalRule | null | undefined;
  return rule?.departmentId ? rule : null;
}
