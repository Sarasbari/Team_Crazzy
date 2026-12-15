import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import {
  unmaskGrievanceRequestSchema,
  unmaskGrievanceResponseSchema,
} from "@/lib/schemas";
import { scheduleLangfuseFlush, withTracedSpan } from "@/lib/telemetry/langfuse";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  scheduleLangfuseFlush();

  const authError = requireOfficerAuth(request);
  if (authError) return authError;

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);
  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = unmaskGrievanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const idempotencyKey = request.headers.get("x-idempotency-key")?.trim() || null;
  const supabase = getSupabaseAdmin();

  const { data: row, error: fetchErr } = await supabase
    .from("grievances")
    .select("grievance_id, complaint_text, sensitive, identity_hiding")
    .eq("grievance_id", grievanceId)
    .maybeSingle();

  if (fetchErr) {
    return jsonError(`DB lookup failed: ${fetchErr.message}`, 500, "DB_ERROR");
  }
  if (!row) {
    return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
  }

  if (idempotencyKey) {
    const { data: existingAudit } = await supabase
      .from("action_logs")
      .select("id")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingAudit) {
      return NextResponse.json(
        unmaskGrievanceResponseSchema.parse({
          grievance_id: row.grievance_id,
          complaint_text: row.complaint_text,
          audit_id: existingAudit.id,
        }),
        { status: 200 }
      );
    }
  }

  const { result } = await withTracedSpan(
    {
      name: "nivaran.officer.identity_unmask",
      observationType: "tool",
      attributes: {
        "langfuse.trace.name": "nivaran_officer_unmask",
        "nivaran.grievance_id": grievanceId,
        "nivaran.identity_hiding": Boolean(row.identity_hiding),
        "nivaran.unmask_reason_length": parsed.data.reason.length,
      },
      // NEVER send unmasked complaint_text into telemetry!
      input: {
        grievance_id: grievanceId,
        reason: parsed.data.reason,
      },
    },
    async () => {
      const { data: auditRow, error: auditErr } = await supabase
        .from("action_logs")
        .insert({
          grievance_id: row.grievance_id,
          actor: "HUMAN_OFFICER",
          action: "IDENTITY_UNMASKED",
          arguments: {
            reason: parsed.data.reason,
          },
          result: {
            identity_hiding: row.identity_hiding,
            revealed: true,
          },
          ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
        })
        .select("id")
        .single();

      if (auditErr || !auditRow) {
        throw new Error(`Failed writing unmask audit log: ${auditErr?.message}`);
      }

      return unmaskGrievanceResponseSchema.parse({
        grievance_id: row.grievance_id,
        complaint_text: row.complaint_text,
        audit_id: auditRow.id,
      });
    }
  );

  return NextResponse.json(result, { status: 200 });
}
