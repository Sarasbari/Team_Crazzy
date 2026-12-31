/**
 * Records a new complaint. The portal's API and the WhatsApp chat both file
 * through here, so place names, screening and injection flags are handled alike.
 */
import type { PostgrestSingleResponse, SupabaseClient } from "@supabase/supabase-js";
import { flagInjection } from "@/lib/ai/injection-log";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { digest } from "@/lib/auth/receipt";
import { inferTalukaFromLocality, normalizeLocality, normalizeTaluka } from "@/lib/constants/nanded";
import type { CreateGrievanceRequest } from "@/lib/schemas";

export interface NewIntake {
  actor: string;
  idempotencyKey: string | null;
  input: CreateGrievanceRequest;
  receipt: string;
  /** Dictation that the voice screen asked to protect. */
  protectedDictation?: boolean;
}

/** What the `create_intake` database function returns. */
export interface IntakeRecord {
  grievance_id: string;
  workflow_stage: string;
  deduplicated: boolean;
  receipt_hash: string;
  [field: string]: unknown;
}

export async function createIntake(db: SupabaseClient, intake: NewIntake): Promise<PostgrestSingleResponse<IntakeRecord>> {
  const { complaint_text, language, broad_location_taluka, broad_location_locality } = intake.input;
  const normalizedLocality = normalizeLocality(broad_location_locality);
  const normalizedTaluka =
    normalizeTaluka(broad_location_taluka) ?? inferTalukaFromLocality(normalizedLocality);
  const screen = runPreLlmSafetyScreen(complaint_text);
  const result = await db.rpc("create_intake", {
    p_key: intake.idempotencyKey ? "intake:" + digest(intake.actor + ":" + intake.idempotencyKey) : null,
    p_hash: digest(JSON.stringify(intake.input)),
    p_row: {
      complaint_text,
      language: language ?? null,
      broad_location_taluka: broad_location_taluka ?? normalizedTaluka,
      broad_location_locality: broad_location_locality ?? normalizedLocality,
      normalized_taluka: normalizedTaluka,
      normalized_locality: normalizedLocality,
      receipt_hash: digest(intake.receipt),
      sensitive: screen.pre_screen_sensitive || !!intake.protectedDictation,
      identity_hiding: true,
      data_origin: "LIVE",
      status: "Submitted",
      workflow_stage: "ANALYSIS_PENDING",
      ai_auto_closed: false,
    },
  });
  if (!result.error && result.data) {
    await flagInjection(db, result.data.grievance_id, "complaint", [complaint_text]);
  }
  return result;
}
