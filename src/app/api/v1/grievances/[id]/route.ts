import { ownsReceipt } from "@/lib/auth/receipt";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { flagInjection } from "@/lib/ai/injection-log";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { REDACTED_COMPLAINT_PLACEHOLDER } from "@/lib/constants/enums";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import {
  inferTalukaFromLocality,
  normalizeLocality,
  normalizeTaluka,
} from "@/lib/constants/nanded";
import type { GrievanceRow } from "@/lib/db/types";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { citizenTrackResponseSchema, patchGrievanceRequestSchema } from "@/lib/schemas";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);

  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  const supabase = getSupabaseAdmin();
  const { data: grvData, error: grvErr } = await supabase
    .from("grievances")
    .select("*")
    .eq("grievance_id", grievanceId)
    .maybeSingle();

  if (grvErr) {
    return jsonError(`DB query failed: ${grvErr.message}`, 500, "DB_ERROR");
  }
  if (!grvData) {
    return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
  }

  const row = grvData as GrievanceRow;

  const owner = ownsReceipt(request, grvData.receipt_hash);
  const hidden =
    !owner ||
    row.identity_hiding ||
    row.sensitive ||
    ["ANALYSIS_PENDING", "ANALYZING", "FAILED_ANALYSIS"].includes(row.workflow_stage);
  let departmentName: string | null = null;
  let recommendedDepartmentId: string | null = row.department_id;
  let recommendedDepartmentName: string | null = null;

  if (row.department_id) {
    const { data: dept } = await supabase
      .from("departments")
      .select("department_name")
      .eq("department_id", row.department_id)
      .maybeSingle();
    departmentName = (dept?.department_name as string | undefined) ?? null;
    recommendedDepartmentName = departmentName;
  } else if (row.category_id) {
    const { data: cat } = await supabase
      .from("category_master")
      .select("responsible_department_id, responsible_department")
      .eq("category_id", row.category_id)
      .maybeSingle();
    recommendedDepartmentId = (cat?.responsible_department_id as string | undefined) ?? null;
    recommendedDepartmentName = (cat?.responsible_department as string | undefined) ?? null;
  }

  const sanitizedComplaint = hidden ? REDACTED_COMPLAINT_PLACEHOLDER : row.complaint_text;

  const responsePayload = citizenTrackResponseSchema.parse({
    grievance_id: row.grievance_id,
    status: row.status,
    workflow_stage: row.workflow_stage,
    category_id: row.category_id ?? null,
    category: row.category ?? null,
    subcategory: row.subcategory ?? null,
    department_id: row.department_id ?? null,
    department_name: departmentName,
    broad_location_taluka: row.broad_location_taluka ?? null,
    broad_location_locality: row.broad_location_locality ?? null,
    normalized_taluka: row.normalized_taluka ?? null,
    normalized_locality: row.normalized_locality ?? null,
    submission_date: row.submission_date,
    resolution_date: row.resolution_date ?? null,
    priority: row.priority ?? null,
    sla_days: row.sla_days ?? null,
    due_at: row.due_at ?? null,
    sensitive: Boolean(row.sensitive),
    identity_hiding: Boolean(row.identity_hiding),
    language: row.language ?? null,
    summary_en: row.summary_en ?? null,
    complaint_text: sanitizedComplaint,
    citizen_ack: row.citizen_ack ?? null,
    missing_fields: Array.isArray(row.missing_fields) ? row.missing_fields : [],
    data_origin: row.data_origin ?? "LIVE",
    created_at: row.created_at,
    updated_at: row.updated_at,
  });

  return NextResponse.json(
    {
      ...responsePayload,
      ...(hidden
        ? {
            summary_en: null,
            citizen_ack: null,
            missing_fields: [],
            language: null,
            broad_location_taluka: null,
            broad_location_locality: null,
            normalized_taluka: null,
            normalized_locality: null,
          }
        : {}),
      ...(!owner
        ? {
            public_tracking: true,
            category_id: null,
            category: null,
            subcategory: null,
            department_id: null,
            department_name: null,
            priority: null,
            sensitive: false,
            identity_hiding: true,
          }
        : {}),
      recommended_department_id: owner ? recommendedDepartmentId : null,
      recommended_department_name: owner ? recommendedDepartmentName : null,
    },
    { status: 200 }
  );
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const rateLimited = enforceRateLimit(request, "grievances:update", {
    limit: 60,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const oversized = rejectOversizedBody(request, 64 * 1024);
  if (oversized) return oversized;

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);

  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
  }

  const parsed = patchGrievanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: existing, error: fetchErr } = await supabase
    .from("grievances")
    .select("*")
    .eq("grievance_id", grievanceId)
    .maybeSingle();

  if (fetchErr) {
    return jsonError(`DB query failed: ${fetchErr.message}`, 500, "DB_ERROR");
  }
  if (!existing) {
    return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
  }

  if (!ownsReceipt(request, existing.receipt_hash))
    return jsonError("Private receipt required.", 403, "RECEIPT_REQUIRED");
  if (existing.workflow_stage === "ANALYZING" || existing.status === "In Progress") {
    return jsonError("Case is already being processed.", 409, "CASE_BUSY");
  }
  const current = existing as GrievanceRow;
  if (current.status === "Resolved" || current.status === "Closed") {
    return jsonError(
      "Cannot modify a resolved or closed grievance.",
      409,
      "GRIEVANCE_FINALIZED"
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.summary_en !== undefined) {
    updates.summary_en = parsed.data.summary_en;
  }
  if (parsed.data.complaint_text !== undefined) {
    updates.complaint_text = parsed.data.complaint_text;
  } else if (parsed.data.additional_details) {
    updates.complaint_text = `${current.complaint_text}\n[Citizen clarification]: ${parsed.data.additional_details}`;
  }

  if (
    parsed.data.broad_location_locality !== undefined ||
    parsed.data.broad_location_taluka !== undefined
  ) {
    const nextLocality =
      parsed.data.broad_location_locality !== undefined
        ? parsed.data.broad_location_locality
        : current.broad_location_locality;
    const normLoc = normalizeLocality(nextLocality);
    const nextTaluka =
      parsed.data.broad_location_taluka !== undefined
        ? parsed.data.broad_location_taluka
        : current.broad_location_taluka;
    const normTal = normalizeTaluka(nextTaluka) ?? inferTalukaFromLocality(normLoc);

    updates.broad_location_locality = nextLocality;
    updates.broad_location_taluka = nextTaluka ?? normTal;
    updates.normalized_locality = normLoc;
    updates.normalized_taluka = normTal;
  }

  const contentChanged =
    parsed.data.complaint_text !== undefined || parsed.data.additional_details !== undefined;
  const locationChanged =
    parsed.data.broad_location_locality !== undefined ||
    parsed.data.broad_location_taluka !== undefined;

  // Edits invalidate the prior classification, embedding, and assignment.
  // Reset to ANALYSIS_PENDING so the next /analyze pass re-derives them.
  // `sensitive` / `identity_hiding` are intentionally preserved so a PATCH can
  // never un-redact a protected case.
  if (contentChanged || locationChanged) {
    const text = String(updates.complaint_text ?? current.complaint_text);
    if (text.length > 5000)
      return jsonError("Complaint exceeds 5000 characters.", 400, "TOO_LONG");
    Object.assign(updates, {
      sensitive: current.sensitive || request.headers.get("x-protected-dictation")==="1" || runPreLlmSafetyScreen(text).pre_screen_sensitive,
      identity_hiding: true,
      workflow_stage: "ANALYSIS_PENDING",
      category_id: null,
      category: null,
      subcategory: null,
      department_id: null,
      priority: null,
      sla_days: null,
      due_at: null,
      embedding: null,
      embedding_model: null,
      decision_evidence: {},
      trace_id: null,
      officer_rationale: null,
      citizen_ack: null,
      missing_fields: [],
    });
    if (parsed.data.summary_en === undefined) {
      updates.summary_en = null;
    }
  }

  const { data: updated, error: updErr } = await supabase
    .from("grievances")
    .update(updates)
    .eq("updated_at", existing.updated_at)
    .eq("receipt_hash", existing.receipt_hash)
    .eq("grievance_id", grievanceId)
    .select(
      "grievance_id, status, workflow_stage, category_id, department_id, summary_en, normalized_taluka, normalized_locality, identity_hiding, updated_at"
    )
    .single();

  if (updErr || !updated) {
    return jsonError(`Update failed: ${updErr?.message}`, 500, "DB_UPDATE_FAILED");
  }

  if (contentChanged || locationChanged)
    await flagInjection(supabase, grievanceId, "follow_up", [String(updates.complaint_text ?? current.complaint_text)]);

  await supabase.from("action_logs").insert({
    grievance_id: grievanceId,
    actor: "CITIZEN",
    action: "CITIZEN_UPDATED_DETAILS",
    arguments: {
      updated_fields: Object.keys(updates),
    },
    result: {
      workflow_stage: updated.workflow_stage,
      status: updated.status,
    },
  });

  return NextResponse.json(
    updated.identity_hiding ? { ...updated, summary_en: null } : updated,
    { status: 200 }
  );
}
