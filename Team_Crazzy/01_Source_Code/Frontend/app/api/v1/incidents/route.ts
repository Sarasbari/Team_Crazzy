import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { REDACTED_COMPLAINT_PLACEHOLDER } from "@/lib/constants/enums";
import { jsonError } from "@/lib/http/responses";
import { hideCitizen } from "@/lib/privacy/citizen";

export async function GET(request: Request) {
  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseAdmin();
  const [{ data: groups, error: grpErr }, { data: members, error: memErr }] =
    await Promise.all([
      supabase
        .from("incident_groups")
        .select("*")
        .order("last_seen", { ascending: false })
        .limit(50),
      supabase.from("incident_members").select("*").order("score_total", { ascending: false }),
    ]);

  if (grpErr || memErr) {
    return jsonError(
      `Failed loading incidents: ${grpErr?.message ?? memErr?.message}`,
      500,
      "DB_ERROR"
    );
  }

  const memberRows = (members ?? []) as Array<{
    incident_id: string;
    grievance_id: string;
    score_total: number;
    score_s: number | null;
    score_g: number | null;
    score_t: number | null;
    link_status: string;
    confirmed_by: string | null;
    created_at: string;
  }>;

  const grievanceIds = [...new Set(memberRows.map((m) => m.grievance_id))];
  const { data: grvs } =
    grievanceIds.length > 0
      ? await supabase
          .from("grievances")
          .select(
            "grievance_id, summary_en, complaint_text, status, workflow_stage, data_origin, normalized_taluka, normalized_locality, submission_date, identity_hiding, language"
          )
          .in("grievance_id", grievanceIds)
      : { data: [] };

  const found = (grvs ?? []) as Array<{
    grievance_id: string;
    summary_en: string | null;
    complaint_text: string;
    status: string;
    workflow_stage: string;
    data_origin: string;
    normalized_taluka: string | null;
    normalized_locality: string | null;
    submission_date: string;
    identity_hiding: boolean;
    language: string | null;
  }>;
  const open = found.filter((g) => !g.identity_hiding);
  const words = await hideCitizen(
    supabase,
    open.flatMap((g) => [
      { report: g.grievance_id, text: g.complaint_text },
      { report: g.grievance_id, text: g.summary_en },
    ])
  );
  const cleaned = new Map(
    open.map((g, i) => [
      g.grievance_id,
      { complaint_text: words[i * 2]!, summary_en: g.summary_en === null ? null : words[i * 2 + 1]! },
    ])
  );

  const grvMap = new Map(
    found.map((g) => [
      g.grievance_id,
      {
        ...g,
        ...(g.identity_hiding
          ? {
              complaint_text: REDACTED_COMPLAINT_PLACEHOLDER,
              summary_en: null,
              normalized_taluka: null,
              normalized_locality: null,
            }
          : cleaned.get(g.grievance_id)),
      },
    ])
  );

  const membersByIncident = new Map<string, Array<Record<string, unknown>>>();
  for (const m of memberRows) {
    const list = membersByIncident.get(m.incident_id) ?? [];
    list.push({
      ...m,
      score_total: Number(m.score_total),
      score_s: m.score_s === null ? null : Number(m.score_s),
      score_g: m.score_g === null ? null : Number(m.score_g),
      score_t: m.score_t === null ? null : Number(m.score_t),
      grievance: grvMap.get(m.grievance_id) ?? null,
    });
    membersByIncident.set(m.incident_id, list);
  }

  const incidents = ((groups ?? []) as Array<Record<string, unknown>>).map((grp) => ({
    ...grp,
    members: membersByIncident.get(String(grp.incident_id)) ?? [],
  }));

  return NextResponse.json({ incidents }, { status: 200 });
}
