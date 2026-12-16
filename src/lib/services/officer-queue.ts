import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  REDACTED_COMPLAINT_PLACEHOLDER,
  type DataOrigin,
  type OfficialStatus,
  type Priority,
  type WorkflowStage,
} from "@/lib/constants/enums";
import { NANDED_TALUKAS } from "@/lib/constants/nanded";
import { computeDepartmentSlaRisk } from "@/lib/engines/sla";
import type { OfficerQueueQuery, SlaAssessmentDto } from "@/lib/schemas";
import { buildLangfuseTraceUrl } from "@/lib/telemetry/langfuse";
import type {
  OfficerActionLogItem,
  OfficerDepartmentOption,
  OfficerIncidentLink,
  OfficerOutboxSummary,
  OfficerQueueItem,
  OfficerQueueResponse,
} from "@/lib/types/ui";

const QUEUE_SELECT = [
  "grievance_id",
  "complaint_text",
  "category_id",
  "category",
  "subcategory",
  "department_id",
  "broad_location_taluka",
  "broad_location_locality",
  "normalized_taluka",
  "normalized_locality",
  "submission_date",
  "resolution_date",
  "status",
  "workflow_stage",
  "priority",
  "sla_days",
  "due_at",
  "sensitive",
  "identity_hiding",
  "resolution_actor",
  "ai_auto_closed",
  "data_origin",
  "language",
  "summary_en",
  "citizen_ack",
  "officer_rationale",
  "missing_fields",
  "trace_id",
  "created_at",
  "updated_at",
].join(", ");

interface QueueGrievanceRow {
  grievance_id: string;
  complaint_text: string;
  category_id: string | null;
  category: string | null;
  subcategory: string | null;
  department_id: string | null;
  broad_location_taluka: string | null;
  broad_location_locality: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  resolution_date: string | null;
  status: OfficialStatus;
  workflow_stage: WorkflowStage;
  priority: Priority | null;
  sla_days: number | null;
  due_at: string | null;
  sensitive: boolean;
  identity_hiding: boolean;
  resolution_actor: string;
  ai_auto_closed: boolean;
  data_origin: DataOrigin;
  language: string | null;
  summary_en: string | null;
  citizen_ack: string | null;
  officer_rationale: string | null;
  missing_fields: string[];
  trace_id: string | null;
  created_at: string;
  updated_at: string;
}

const NEEDS_REVIEW_STAGES = [
  "REVIEW_PENDING",
  "UNCLASSIFIED",
  "FAILED_ANALYSIS",
  "ANALYSIS_PENDING",
  "ACTION_PENDING",
] as const;

export async function getOfficerQueue(
  params: OfficerQueueQuery
): Promise<OfficerQueueResponse> {
  const { filter, taluka, search, limit, offset } = params;
  const supabase = getSupabaseAdmin();

  const [
    { data: summaryRows, error: summaryErr },
    { data: incidentLinksData },
    { data: deptsData },
    { data: catsData },
  ] = await Promise.all([
    supabase
      .from("grievances")
      .select(
        "grievance_id, workflow_stage, status, priority, sla_days, sensitive, normalized_taluka, category_id, data_origin"
      ),
    supabase
      .from("incident_members")
      .select("incident_id, grievance_id, score_total, score_s, score_g, score_t, link_status")
      .neq("link_status", "REJECTED"),
    supabase.from("departments").select("department_id, department_name, mock_webhook_id"),
    supabase
      .from("category_master")
      .select("category_id, responsible_department_id, responsible_department, sla_days"),
  ]);

  if (summaryErr) {
    throw new Error(`Queue summary failed: ${summaryErr.message}`);
  }

  const repeatIdSet = new Set<string>();
  const incidentByGrv = new Map<string, OfficerIncidentLink[]>();

  for (const link of (incidentLinksData ?? []) as Array<{
    incident_id: string;
    grievance_id: string;
    score_total: number;
    score_s: number | null;
    score_g: number | null;
    score_t: number | null;
    link_status: OfficerIncidentLink["link_status"];
  }>) {
    repeatIdSet.add(link.grievance_id);
    const list = incidentByGrv.get(link.grievance_id) ?? [];
    list.push({
      incident_id: link.incident_id,
      score_total: Number(link.score_total),
      score_s: link.score_s === null ? null : Number(link.score_s),
      score_g: link.score_g === null ? null : Number(link.score_g),
      score_t: link.score_t === null ? null : Number(link.score_t),
      link_status: link.link_status,
    });
    incidentByGrv.set(link.grievance_id, list);
  }

  const allMeta = (summaryRows ?? []) as Array<{
    grievance_id: string;
    workflow_stage: string;
    status: string;
    priority: string | null;
    sla_days: number | null;
    sensitive: boolean;
    normalized_taluka: string | null;
    category_id: string | null;
    data_origin: string;
  }>;

  const talukaCounts = new Map<string, number>();
  for (const t of NANDED_TALUKAS) talukaCounts.set(t, 0);

  let needsReviewCount = 0;
  let slaRiskCount = 0;
  let sensitiveCount = 0;
  let repeatCount = 0;

  for (const r of allMeta) {
    if ((NEEDS_REVIEW_STAGES as readonly string[]).includes(r.workflow_stage)) {
      needsReviewCount += 1;
    }
    if (
      (r.status === "Submitted" || r.status === "In Progress") &&
      (r.priority === "CRITICAL" ||
        r.priority === "HIGH" ||
        (r.sla_days !== null && r.sla_days <= 3))
    ) {
      slaRiskCount += 1;
    }
    if (r.sensitive) sensitiveCount += 1;
    if (repeatIdSet.has(r.grievance_id) || r.category_id === "C029") repeatCount += 1;
    if (r.normalized_taluka) {
      talukaCounts.set(
        r.normalized_taluka,
        (talukaCounts.get(r.normalized_taluka) ?? 0) + 1
      );
    }
  }

  let query = supabase
    .from("grievances")
    .select(QUEUE_SELECT)
    .order("created_at", { ascending: false })
    .order("submission_date", { ascending: false })
    .range(offset, offset + limit - 1);

  if (taluka && taluka.length > 0) {
    query = query.eq("normalized_taluka", taluka);
  }

  if (search && search.length > 0) {
    const safeSearch = search.replace(/[,%()]/g, " ").trim();
    if (safeSearch.length > 0) {
      query = query.or(
        `grievance_id.ilike.%${safeSearch}%,summary_en.ilike.%${safeSearch}%,normalized_locality.ilike.%${safeSearch}%,normalized_taluka.ilike.%${safeSearch}%,category.ilike.%${safeSearch}%`
      );
    }
  }

  if (filter === "needs_review") {
    query = query.in("workflow_stage", [...NEEDS_REVIEW_STAGES]);
  } else if (filter === "sensitive") {
    query = query.eq("sensitive", true);
  } else if (filter === "sla_risk") {
    query = query
      .in("status", ["Submitted", "In Progress"])
      .or("priority.eq.CRITICAL,priority.eq.HIGH,sla_days.lte.3");
  } else if (filter === "repeat") {
    const ids = [...repeatIdSet];
    if (ids.length > 0) {
      query = query.or(
        `category_id.eq.C029,grievance_id.in.(${ids.slice(0, 150).join(",")})`
      );
    } else {
      query = query.eq("category_id", "C029");
    }
  }

  const { data: rowsData, error: rowsErr } = await query;
  if (rowsErr) {
    throw new Error(`Queue query failed: ${rowsErr.message}`);
  }

  const rows = (rowsData ?? []) as unknown as QueueGrievanceRow[];
  const grievanceIds = rows.map((r) => r.grievance_id);

  const deptMap = new Map(
    ((deptsData ?? []) as OfficerDepartmentOption[]).map((d) => [d.department_id, d])
  );

  const catMap = new Map(
    ((catsData ?? []) as Array<{
      category_id: string;
      responsible_department_id: string;
      responsible_department: string;
      sla_days: number;
    }>).map((c) => [c.category_id, c])
  );

  const [{ data: logsData }, { data: outboxData }] =
    grievanceIds.length > 0
      ? await Promise.all([
          supabase
            .from("action_logs")
            .select("id, grievance_id, actor, action, arguments, result, created_at")
            .in("grievance_id", grievanceIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("notification_outbox")
            .select("id, grievance_id, mock_webhook_id, status, attempts, created_at")
            .in("grievance_id", grievanceIds)
            .order("created_at", { ascending: false }),
        ])
      : [{ data: [] }, { data: [] }];

  const logsByGrv = new Map<string, OfficerActionLogItem[]>();
  const unmaskCountByGrv = new Map<string, number>();

  for (const log of (logsData ?? []) as OfficerActionLogItem[]) {
    if (log.action === "IDENTITY_UNMASKED") {
      unmaskCountByGrv.set(
        log.grievance_id,
        (unmaskCountByGrv.get(log.grievance_id) ?? 0) + 1
      );
    }
    const existing = logsByGrv.get(log.grievance_id) ?? [];
    if (existing.length < 6) {
      existing.push(log);
      logsByGrv.set(log.grievance_id, existing);
    }
  }

  const latestOutboxByGrv = new Map<string, OfficerOutboxSummary>();
  for (const ob of (outboxData ?? []) as OfficerOutboxSummary[]) {
    if (!latestOutboxByGrv.has(ob.grievance_id)) {
      latestOutboxByGrv.set(ob.grievance_id, ob);
    }
  }

  const slaCache = new Map<string, SlaAssessmentDto | null>();
  const items: OfficerQueueItem[] = await Promise.all(
    rows.map(async (row) => {
      const catInfo = row.category_id ? catMap.get(row.category_id) : undefined;
      const targetDeptId =
        row.department_id ?? catInfo?.responsible_department_id ?? null;
      const deptInfo = targetDeptId ? deptMap.get(targetDeptId) : undefined;
      const effectiveSla = row.sla_days ?? catInfo?.sla_days ?? null;

      let slaAssessment: SlaAssessmentDto | null = null;
      if (targetDeptId) {
        const cacheKey = `${targetDeptId}:${effectiveSla ?? "none"}`;
        if (!slaCache.has(cacheKey)) {
          slaCache.set(
            cacheKey,
            await computeDepartmentSlaRisk(targetDeptId, effectiveSla).catch(
              () => null
            )
          );
        }
        slaAssessment = slaCache.get(cacheKey) ?? null;
      }

      return {
        ...row,
        complaint_text: row.identity_hiding
          ? REDACTED_COMPLAINT_PLACEHOLDER
          : row.complaint_text,
        department_name: row.department_id
          ? (deptMap.get(row.department_id)?.department_name ?? null)
          : null,
        recommended_department_id: targetDeptId,
        recommended_department_name:
          deptInfo?.department_name ?? catInfo?.responsible_department ?? null,
        mock_webhook_id: deptInfo?.mock_webhook_id ?? null,
        incident_links: incidentByGrv.get(row.grievance_id) ?? [],
        sla_assessment: slaAssessment,
        recent_action_logs: logsByGrv.get(row.grievance_id) ?? [],
        unmask_events_count: unmaskCountByGrv.get(row.grievance_id) ?? 0,
        latest_outbox: latestOutboxByGrv.get(row.grievance_id) ?? null,
        langfuse_trace_url: buildLangfuseTraceUrl(row.trace_id),
      };
    })
  );

  items.sort((a, b) => {
    if (a.data_origin !== b.data_origin) {
      return a.data_origin === "LIVE" ? -1 : 1;
    }
    return b.created_at.localeCompare(a.created_at);
  });

  const talukaHotspots = [...talukaCounts.entries()]
    .map(([name, count]) => ({ taluka: name, count }))
    .sort((a, b) => b.count - a.count || a.taluka.localeCompare(b.taluka));

  return {
    filter,
    offset,
    limit,
    has_more: rows.length === limit,
    kpis: {
      needs_review: needsReviewCount,
      sla_risk: slaRiskCount,
      sensitive: sensitiveCount,
      repeat: repeatCount,
      all: allMeta.length,
    },
    taluka_hotspots: talukaHotspots,
    departments: [...deptMap.values()],
    items,
  };
}
