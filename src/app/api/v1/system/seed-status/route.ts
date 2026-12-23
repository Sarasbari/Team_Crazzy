import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  loadVerifiedSeedDataset,
  upsertVerifiedSeedDataset,
} from "@/lib/db/seed-loader";
import { jsonError } from "@/lib/http/responses";

export async function GET(request: Request) {
  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseAdmin();
  const [
    { count: deptCount, error: dErr },
    { count: catCount, error: cErr },
    { count: synthCount, error: sErr },
    { count: liveCount, error: lErr },
    { count: embCount, error: eErr },
  ] = await Promise.all([
    supabase.from("departments").select("department_id", { count: "exact", head: true }),
    supabase.from("category_master").select("category_id", { count: "exact", head: true }),
    supabase
      .from("grievances")
      .select("grievance_id", { count: "exact", head: true })
      .eq("data_origin", "SYNTHETIC_DEMO"),
    supabase
      .from("grievances")
      .select("grievance_id", { count: "exact", head: true })
      .eq("data_origin", "LIVE"),
    supabase
      .from("grievances")
      .select("grievance_id", { count: "exact", head: true })
      .not("embedding", "is", null),
  ]);

  const firstErr = dErr ?? cErr ?? sErr ?? lErr ?? eErr;
  if (firstErr) {
    return jsonError(`Failed reading seed status: ${firstErr.message}`, 500, "DB_ERROR");
  }

  return NextResponse.json(
    {
      departments_count: deptCount ?? 0,
      categories_count: catCount ?? 0,
      synthetic_grievances_count: synthCount ?? 0,
      live_grievances_count: liveCount ?? 0,
      embedded_grievances_count: embCount ?? 0,
    },
    { status: 200 }
  );
}

export async function POST(request: Request) {
  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  try {
    const dataset = loadVerifiedSeedDataset();
    const supabase = getSupabaseAdmin();
    const result = await upsertVerifiedSeedDataset(supabase, dataset);

    return NextResponse.json(
      {
        imported: true,
        departments_count: result.departments_count,
        categories_count: result.categories_count,
        synthetic_grievances_count: result.synthetic_grievances_count,
      },
      { status: 200 }
    );
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "CSV re-import failed",
      500,
      "CSV_IMPORT_FAILED"
    );
  }
}
