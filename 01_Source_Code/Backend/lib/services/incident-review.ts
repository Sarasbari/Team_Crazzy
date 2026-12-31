import type { getSupabaseAdmin } from "@/lib/db/supabase";

export interface MemberReview {
  incidentId: string;
  report: string;
  status: "CONFIRMED" | "REJECTED";
  note: string | null;
  idempotencyKey?: string | null;
  /** The staff membership that decided, when the caller has one. */
  member?: string;
}

/** Records an officer's verdict on one report in a group, recounts the group and writes the audit row. */
export async function reviewIncidentMember(db: ReturnType<typeof getSupabaseAdmin>, review: MemberReview) {
  const { incidentId, report, status } = review;
  const { error: updateError } = await db
    .from("incident_members")
    .update({ link_status: status, confirmed_by: "HUMAN_OFFICER" })
    .eq("incident_id", incidentId)
    .eq("grievance_id", report);
  if (updateError) throw new Error(updateError.message);

  const { count } = await db
    .from("incident_members")
    .select("grievance_id", { count: "exact", head: true })
    .eq("incident_id", incidentId)
    .neq("link_status", "REJECTED");
  const activeCount = count ?? 0;
  await db
    .from("incident_groups")
    .update({ case_count: activeCount, last_seen: new Date().toISOString() })
    .eq("incident_id", incidentId);

  const { data: audit, error: logError } = await db
    .from("action_logs")
    .insert({
      grievance_id: report,
      actor: "HUMAN_OFFICER",
      action: "INCIDENT_MEMBER_REVIEWED",
      arguments: {
        incident_id: incidentId,
        link_status: status,
        note: review.note,
        ...(review.member ? { member: review.member } : {}),
      },
      result: { link_status: status, active_case_count: activeCount },
      ...(review.idempotencyKey ? { idempotency_key: review.idempotencyKey } : {}),
    })
    .select("id")
    .single();
  if (logError) throw new Error(logError.message);

  return {
    incident_id: incidentId,
    grievance_id: report,
    link_status: status,
    confirmed_by: "HUMAN_OFFICER" as const,
    case_count: activeCount,
    audit_id: (audit?.id as string | undefined) ?? null,
  };
}
