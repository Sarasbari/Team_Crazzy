import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  inferTalukaFromLocality,
  normalizeLocality,
  normalizeTaluka,
} from "@/lib/constants/nanded";
import {
  enforceRateLimit,
  rejectOversizedBody,
} from "@/lib/http/guards";
import { jsonError } from "@/lib/http/responses";
import { logEvent, logRequest } from "@/lib/observability/logger";
import {
  createGrievanceRequestSchema,
  createGrievanceResponseSchema,
  idempotencyKeySchema,
} from "@/lib/schemas";

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  const startedAt = Date.now();
  const rateLimited = enforceRateLimit(request, "grievances:create", {
    limit: 20,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const oversized = rejectOversizedBody(request, MAX_BODY_BYTES);
  if (oversized) return oversized;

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

  const rawIdempotencyKey = request.headers.get("idempotency-key");
  let idempotencyKey: string | null = null;
  if (rawIdempotencyKey && rawIdempotencyKey.trim().length > 0) {
    const idem = idempotencyKeySchema.safeParse(rawIdempotencyKey);
    if (!idem.success) {
      return jsonError(
        idem.error.issues.map((i) => i.message).join("; "),
        400,
        "INVALID_IDEMPOTENCY_KEY"
      );
    }
    idempotencyKey = idem.data;
  }

  const { complaint_text, language, broad_location_taluka, broad_location_locality } =
    parsed.data;

  const normalizedLocality = normalizeLocality(broad_location_locality);
  const normalizedTaluka =
    normalizeTaluka(broad_location_taluka) ??
    inferTalukaFromLocality(normalizedLocality);

  const supabase = getSupabaseAdmin();

  // Idempotent replay: a repeated submit with the same key returns the original
  // grievance instead of creating a duplicate (best-effort within the DB race).
  if (idempotencyKey) {
    const { data: existingLog, error: idemErr } = await supabase
      .from("action_logs")
      .select("grievance_id")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (idemErr) {
      return jsonError(
        `Idempotency lookup failed: ${idemErr.message}`,
        500,
        "DB_ERROR"
      );
    }

    if (existingLog?.grievance_id) {
      const { data: existing } = await supabase
        .from("grievances")
        .select(
          "grievance_id, status, workflow_stage, normalized_taluka, normalized_locality"
        )
        .eq("grievance_id", existingLog.grievance_id)
        .maybeSingle();

      if (existing) {
        return NextResponse.json(
          {
            grievance_id: existing.grievance_id,
            status: existing.status,
            workflow_stage: existing.workflow_stage,
            normalized_taluka: existing.normalized_taluka ?? null,
            normalized_locality: existing.normalized_locality ?? null,
            deduplicated: true,
          },
          { status: 200 }
        );
      }
    }
  }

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

  const { error: logErr } = await supabase.from("action_logs").insert({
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
    ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
  });

  if (logErr) {
    logEvent("warn", "grievance.submit_log_failed", {
      grievance_id: inserted.grievance_id,
      idempotency_key: idempotencyKey,
      error: logErr.message,
    });
  }

  const payload = createGrievanceResponseSchema.parse(inserted);
  logRequest({
    route: "/api/v1/grievances",
    method: "POST",
    status: 201,
    durationMs: Date.now() - startedAt,
    fields: {
      grievance_id: payload.grievance_id,
      idempotency_key: idempotencyKey,
    },
  });
  return NextResponse.json(payload, { status: 201 });
}
