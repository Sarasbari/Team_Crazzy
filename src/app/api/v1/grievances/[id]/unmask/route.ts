import { NextResponse } from "next/server";
import { requireStaffAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { unmaskGrievanceRequestSchema, unmaskGrievanceResponseSchema } from "@/lib/schemas";
import { scheduleLangfuseFlush, withTracedSpan } from "@/lib/telemetry/langfuse";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  scheduleLangfuseFlush();

  const staff = await requireStaffAuth(request, { allowedRoles: ["officer", "admin"], district: "Nanded", requireClearance: true });
  if (!staff.ok) return staff.response;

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

  const { result } = await withTracedSpan(
    {
      name: "nivaran.officer.identity_unmask",
      observationType: "tool",
      sessionId: grievanceId,
      userId: staff.member.member_id,
      attributes: {
        "nivaran.grievance_id": grievanceId,
        "nivaran.unmask_reason_length": parsed.data.reason.length,
      },
    },
    () =>
      Promise.resolve(
        supabase.rpc("reveal_identity", {
          p_id: grievanceId,
          p_reason: parsed.data.reason,
          p_key: "unmask:" + staff.member.member_id + ":" + (idempotencyKey || crypto.randomUUID()),
        })
      )
  );
  if (result.error) {
    if (result.error.code === "23505")
      return jsonError("Key already used.", 409, "KEY_CONFLICT");
    if (result.error.code === "P0002") return jsonError("Case unavailable.", 404, "NOT_FOUND");
    return jsonError("Reveal could not be audited.", 500, "AUDIT_FAILED");
  }
  return NextResponse.json(unmaskGrievanceResponseSchema.parse(result.data), {
    headers: { "Cache-Control": "no-store" },
  });
}
