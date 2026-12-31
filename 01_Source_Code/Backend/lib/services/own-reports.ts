/**
 * The citizen's own open reports, so a repeat is noticed before it is filed.
 * The website and the WhatsApp chat both go through here.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { flagInjection } from "@/lib/ai/injection-log";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { inferTalukaFromLocality, normalizeLocality, normalizeTaluka } from "@/lib/constants/nanded";

export interface OwnReport {
  report: string;
  category: string | null;
  categoryName: string | null;
  filed: string;
}

export interface DraftPlace {
  taluka?: string | null;
  locality?: string | null;
  category?: string | null;
}

export interface Addition {
  note?: string;
  /** JPEG as base64, already stripped of location and camera data. */
  photos?: string[];
}

/** Why words could not be added: the report is private, or no longer open. */
export class NotAdded extends Error {
  constructor(readonly reason: "private" | "closed") {
    super(reason);
    this.name = "NotAdded";
  }
}

/** Open reports of this account for the same kind of problem in the same place. */
export async function openOwnReports(db: SupabaseClient, owner: string, place: DraftPlace): Promise<OwnReport[]> {
  // Normalised as intake normalises, so both sides of the comparison agree.
  const locality = normalizeLocality(place.locality);
  const taluka = normalizeTaluka(place.taluka) ?? inferTalukaFromLocality(locality);
  const { data, error } = await db.rpc("own_report", {
    p_owner: owner,
    p_op: "open",
    p_input: { locality, taluka, category: place.category || null },
  });
  if (error) throw error;
  return Array.isArray(data) ? (data as OwnReport[]) : [];
}

/** Puts new words or photos on a report the account already filed. */
export async function addToOwnReport(db: SupabaseClient, owner: string, report: string, addition: Addition): Promise<void> {
  const note = addition.note?.trim();
  // Private details are filed as their own protected report, never attached to an ordinary one.
  if (note && runPreLlmSafetyScreen(note).pre_screen_sensitive) throw new NotAdded("private");
  const { error } = await db.rpc("own_report", {
    p_owner: owner,
    p_op: "add",
    p_input: { report, ...(note ? { note } : {}), ...(addition.photos?.length ? { photos: addition.photos } : {}) },
  });
  if (error) {
    // Not this account's, finished, or already holding all it can.
    if (error.code === "42501" || error.code === "23514") throw new NotAdded("closed");
    throw error;
  }
  if (note) await flagInjection(db, report, "follow_up", [note]);
}
