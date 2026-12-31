/**
 * Free text that staff read, without the citizen's name or contacts. The database
 * does the cleaning, so the name never leaves it (citizen_safe_text).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface CitizenText {
  report: string;
  text: string | null | undefined;
}

/** Cleaned texts in the order given. Throws rather than hand back raw words. */
export async function hideCitizen(db: SupabaseClient, items: readonly CitizenText[]): Promise<string[]> {
  if (!items.length) return [];
  const { data, error } = await db.rpc("citizen_safe_texts", { p_items: items });
  if (error || !Array.isArray(data) || data.length !== items.length)
    throw new Error("Citizen text could not be cleaned.");
  return data as string[];
}
