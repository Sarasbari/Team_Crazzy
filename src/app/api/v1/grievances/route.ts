import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  inferTalukaFromLocality,
  normalizeLocality,
  normalizeTaluka,
} from "@/lib/constants/nanded";
import { jsonError } from "@/lib/http/responses";
import {
  createGrievanceRequestSchema,
  createGrievanceResponseSchema,
} from "@/lib/schemas";

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = createGrievanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const { complaint_text, language, broad_location_taluka, broad_location_locality } =
    parsed.data;

  const normalizedLocality = normalizeLocality(broad_location_locality);
  const normalizedTaluka =
    normalizeTaluka(broad_location_taluka) ??
    inferTalukaFromLocality(normalizedLocality);

  const supabase = getSupabaseAdmin();

  // Persist-First (No Silent Drops): commit DB row before any AI/embedding/webhook runs
  const { data: inserted, error: insertErr } = await supabase
    .from("grievances")
    .insert({
      complaint_text,
      category_id: null,
      department_id: null,
      broad_location_taluka: broad_location_taluka ?? normalizedTaluka,
      broad_location_locality: broad_location_locality ?? normalizedLocality,
      normalized_taluka: normalizedTaluka,
      normalized_locality: normalizedLocality,
      status: "Submitted",
      workflow_stage: "ANALYSIS_PENDING",
      data_origin: "LIVE",
      language: language ?? null,
      ai_auto_closed: false,
      resolution_actor: "NOT_RESOLVED",
    })
    .select("grievance_id, status, workflow_stage, normalized_taluka, normalized_locality")
    .single();

  if (insertErr || !inserted) {
    return jsonError(
      `Failed persisting grievance: ${insertErr?.message ?? "Unknown DB error"}`,
      500,
      "DB_INSERT_FAILED"
    );
  }

  await supabase.from("action_logs").insert({
    grievance_id: inserted.grievance_id,
    actor: "CITIZEN",
    action: "GRIEVANCE_SUBMITTED",
    arguments: {
      normalized_taluka: inserted.normalized_taluka,
      normalized_locality: inserted.normalized_locality,
      language: language ?? null,
    },
    result: {
      status: inserted.status,
      workflow_stage: inserted.workflow_stage,
    },
  });

  const payload = createGrievanceResponseSchema.parse(inserted);
  return NextResponse.json(payload, { status: 201 });
}
