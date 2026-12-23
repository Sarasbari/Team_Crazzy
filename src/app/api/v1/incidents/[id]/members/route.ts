import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { jsonError } from "@/lib/http/responses";
import { patchIncidentMemberRequestSchema } from "@/lib/schemas";
import { scheduleLangfuseFlush, withTracedSpan } from "@/lib/telemetry/langfuse";

function normalizeIncidentIdParam(raw: string): string {
  const trimmed = decodeURIComponent(raw).trim().toUpperCase();
  if (/^INC-\d{5,}$/.test(trimmed)) return trimmed;
  const match = /^(?:INC[\s-]*)?(\d{1,6})$/.exec(trimmed);
  if (match && match[1]) {
    return `INC-${match[1].padStart(5, "0")}`;
  }
  return trimmed;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  scheduleLangfuseFlush();

  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const { id } = await context.params;
  const incidentId = normalizeIncidentIdParam(id);
  if (!/^INC-\d{5,}$/.test(incidentId)) {
    return jsonError("Invalid incident ID format.", 400, "INVALID_INCIDENT_ID");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = patchIncidentMemberRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const { grievance_id, link_status, note } = parsed.data;
  const idempotencyKey = request.headers.get("x-idempotency-key")?.trim() || null;
  const supabase = getSupabaseAdmin();

  if (idempotencyKey) {
    const { data: existingLog } = await supabase
      .from("action_logs")
      .select("id, result")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingLog) {
      return NextResponse.json(
        {
          incident_id: incidentId,
          grievance_id,
          audit_id: existingLog.id,
          ...(existingLog.result as Record<string, unknown>),
          deduplicated: true,
        },
        { status: 200 }
      );
    }
  }

  const { data: existingMember, error: memFetchErr } = await supabase
    .from("incident_members")
    .select("*")
    .eq("incident_id", incidentId)
    .eq("grievance_id", grievance_id)
    .maybeSingle();

  if (memFetchErr) {
    return jsonError(`DB lookup failed: ${memFetchErr.message}`, 500, "DB_ERROR");
  }
  if (!existingMember) {
    return jsonError(
      `Incident member (${incidentId}, ${grievance_id}) not found.`,
      404,
      "NOT_FOUND"
    );
  }

  const { result } = await withTracedSpan(
    {
      name: "nivaran.officer.incident_member_review",
      observationType: "tool",
      attributes: {
        "langfuse.trace.name": "nivaran_incident_review",
        "nivaran.incident_id": incidentId,
        "nivaran.grievance_id": grievance_id,
        "nivaran.link_status": link_status,
      },
    },
    async () => {
      const { error: updErr } = await supabase
        .from("incident_members")
        .update({
          link_status,
          confirmed_by: "HUMAN_OFFICER",
        })
        .eq("incident_id", incidentId)
        .eq("grievance_id", grievance_id);

      if (updErr) throw new Error(updErr.message);

      const { count } = await supabase
        .from("incident_members")
        .select("grievance_id", { count: "exact", head: true })
        .eq("incident_id", incidentId)
        .neq("link_status", "REJECTED");

      const activeCount = count ?? 0;
      await supabase
        .from("incident_groups")
        .update({
          case_count: activeCount,
          last_seen: new Date().toISOString(),
        })
        .eq("incident_id", incidentId);

      const { data: auditRow, error: logErr } = await supabase
        .from("action_logs")
        .insert({
          grievance_id,
          actor: "HUMAN_OFFICER",
          action: "INCIDENT_MEMBER_REVIEWED",
          arguments: { incident_id: incidentId, link_status, note: note ?? null },
          result: { link_status, active_case_count: activeCount },
          ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
        })
        .select("id")
        .single();

      if (logErr) throw new Error(logErr.message);

      return {
        incident_id: incidentId,
        grievance_id,
        link_status,
        confirmed_by: "HUMAN_OFFICER",
        case_count: activeCount,
        audit_id: auditRow?.id ?? null,
      };
    }
  );

  return NextResponse.json(result, { status: 200 });
}
