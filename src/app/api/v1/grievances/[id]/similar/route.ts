import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { retrieveSimilarCases } from "@/lib/engines/rag";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { hideCitizen } from "@/lib/privacy/citizen";

function parsePgVector(raw: unknown): number[] | null {
  if (Array.isArray(raw)) {
    const nums = raw.map(Number);
    return nums.length === 768 && nums.every(Number.isFinite) ? nums : null;
  }
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/^\[|\]$/g, "");
    if (!cleaned) return null;
    const nums = cleaned.split(",").map((s) => Number(s));
    return nums.length === 768 && nums.every(Number.isFinite) ? nums : null;
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);
  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("grievances")
    .select("grievance_id, embedding, sensitive")
    .eq("grievance_id", grievanceId)
    .maybeSingle();

  if (error) return jsonError(`DB error: ${error.message}`, 500, "DB_ERROR");
  if (!data) return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");

  if (data.sensitive) {
    return NextResponse.json(
      { grievance_id: grievanceId, excluded_from_public_rag: true, similar_cases: [] },
      { status: 200 }
    );
  }

  const vec = parsePgVector(data.embedding);
  if (!vec) {
    return NextResponse.json(
      { grievance_id: grievanceId, excluded_from_public_rag: false, similar_cases: [] },
      { status: 200 }
    );
  }

  const similarCases = await retrieveSimilarCases({
    embedding: vec,
    excludeGrievanceId: grievanceId,
    matchCount: 5,
  });

  const words = await hideCitizen(
    supabase,
    similarCases.map((found) => ({ report: found.grievance_id, text: found.summary_en }))
  );

  return NextResponse.json(
    {
      grievance_id: grievanceId,
      excluded_from_public_rag: false,
      similar_cases: similarCases.map((found, i) => ({
        ...found,
        summary_en: found.summary_en === null ? null : words[i],
      })),
    },
    { status: 200 }
  );
}
