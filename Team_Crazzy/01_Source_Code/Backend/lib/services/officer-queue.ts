import { hideCitizen } from "@/lib/privacy/citizen";
import { CHECKLIST_ACTION } from "@/lib/engines/work-job";
import { priorityIds } from "@/lib/officer-priority";
import {
  buildQueueCursorFilter,
  compareQueueOrder,
  decodeQueueCursor,
  encodeQueueCursor,
  isStrictlyAfterCursor,
  QUEUE_SORT_VERSION,
} from "@/lib/services/officer-queue-cursor";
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
import type { OfficerQueueQuery } from "@/lib/schemas";
import { buildLangfuseTraceUrl } from "@/lib/telemetry/langfuse";
import type {
  OfficerActionLogItem,
  OfficerDepartmentOption,
  OfficerIncidentLink,
  IncidentPeer,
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
  "decision_evidence",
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

const CITIZEN_WORDS = ["complaint_text", "summary_en", "officer_rationale", "citizen_ack"] as const;

const NEEDS_REVIEW_STAGES = [
  "REVIEW_PENDING",
  "UNCLASSIFIED",
  "FAILED_ANALYSIS",
  "ANALYSIS_PENDING",
  "ACTION_PENDING",
] as const;

export async function getOfficerQueue(
    params: OfficerQueueQuery, overview = false, exact = false, includeTotal = false
): Promise<OfficerQueueResponse> {
  const { filter, taluka, search, limit, offset, cursor } = params;
  const cursorScope = {
    filter,
    taluka: taluka ?? "",
    search: search ?? "",
  };
  const decodedCursor = cursor ? decodeQueueCursor(cursor, cursorScope) : null;
  if (cursor && !decodedCursor) {
    throw new Error("INVALID_CURSOR");
  }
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
        "grievance_id, workflow_stage, status, department_id, priority, sla_days, sensitive, normalized_taluka, category_id, data_origin, created_at"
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

  const deptMap = new Map(
    ((deptsData ?? []) as OfficerDepartmentOption[]).map((d) => [d.department_id, d])
  );

  const catMap = new Map(
    (
      (catsData ?? []) as Array<{
        category_id: string;
        responsible_department_id: string;
        responsible_department: string;
        sla_days: number;
      }>
    ).map((c) => [c.category_id, c])
  );

  const allMeta = (summaryRows ?? []) as Array<{
    created_at: string;
    grievance_id: string;
    workflow_stage: string;
    status: string;
    department_id: string | null;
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
  const riskIds: string[] = [];
  const stats = new Map<
    string,
    Promise<Awaited<ReturnType<typeof computeDepartmentSlaRisk>>>
  >();
  function assess(row: {
    category_id: string | null;
    department_id: string | null;
    sla_days: number | null;
  }) {
    const category = row.category_id ? catMap.get(row.category_id) : null;
    const dept = row.department_id ?? category?.responsible_department_id;
    if (!dept) return null;
    const days = row.sla_days ?? category?.sla_days ?? null;
    const key = dept + ":" + days;
    if (!stats.has(key))
      stats.set(
        key,
        computeDepartmentSlaRisk(dept, days).catch(() => null)
      );
    return stats.get(key);
  }
  await Promise.all(
    allMeta.map(async (row) => {
      if (
        ["Submitted", "In Progress"].includes(row.status) &&
        (await assess(row))?.risk_band === "HIGH"
      )
        riskIds.push(row.grievance_id);
    })
  );
  let sensitiveCount = 0;
  let repeatCount = 0;

  for (const r of allMeta) {
    if ((NEEDS_REVIEW_STAGES as readonly string[]).includes(r.workflow_stage)) {
      needsReviewCount += 1;
    }
    if (r.sensitive) sensitiveCount += 1;
    if (repeatIdSet.has(r.grievance_id) || r.category_id === "C029") repeatCount += 1;
    if (r.normalized_taluka) {
      talukaCounts.set(r.normalized_taluka, (talukaCounts.get(r.normalized_taluka) ?? 0) + 1);
    }
  }

  let query = supabase
    .from("grievances")
    .select(QUEUE_SELECT,includeTotal?{count:"exact"}:undefined)
    .order("data_origin", { ascending: true }) // "LIVE" sorts before "SYNTHETIC_DEMO" globally
    .order("created_at", { ascending: false })
    .order("submission_date", { ascending: false })
    .order("grievance_id",{ascending:false});
  if (decodedCursor) {
    query = query.or(buildQueueCursorFilter(decodedCursor));
    query = query.range(0, limit);
  } else {
    query = query.range(offset, offset + limit);
  }

  const top = overview ? priorityIds(allMeta, new Set(riskIds), NEEDS_REVIEW_STAGES) : null;
  if (top) query = query.in("grievance_id", top.length ? top : ["NONE"]);

  if (taluka && taluka.length > 0) {
    query = query.eq("normalized_taluka", taluka);
  }

  if (exact && search) {
    query = query.eq("grievance_id", search);
  } else if (search && search.length > 0) {
    const safeSearch = search.replace(/[,%()]/g, " ").trim();
    if (safeSearch.length > 0) {
      query = query.or(
        `grievance_id.ilike.%${safeSearch}%,normalized_locality.ilike.%${safeSearch}%,normalized_taluka.ilike.%${safeSearch}%,category.ilike.%${safeSearch}%`
      );
    }
  }

  if (filter === "needs_review") {
    query = query.in("workflow_stage", [...NEEDS_REVIEW_STAGES]);
  } else if (filter === "sensitive") {
    query = query.eq("sensitive", true);
  } else if (filter === "sla_risk") {
    query = query.in("grievance_id", riskIds.length ? riskIds : ["NONE"]);
  } else if (filter === "repeat") {
    const ids = [...repeatIdSet];
    if (ids.length > 0) {
      query = query.or(`category_id.eq.C029,grievance_id.in.(${ids.slice(0, 150).join(",")})`);
    } else {
      query = query.eq("category_id", "C029");
    }
  }

  const { data: rowsData, error: rowsErr, count } = await query;
  if (rowsErr) {
    throw new Error(`Queue query failed: ${rowsErr.message}`);
  }

  const orderedRows = ((rowsData ?? []) as unknown as QueueGrievanceRow[]).filter((row) =>
    decodedCursor ? isStrictlyAfterCursor(row, decodedCursor) : true
  );
  const rows = orderedRows.slice(0, limit);
  const hasMore = orderedRows.length > limit;
  const lastRow = rows.at(-1);
  const nextCursor =
    hasMore && lastRow
      ? encodeQueueCursor({
          v: QUEUE_SORT_VERSION,
          ...cursorScope,
          live: lastRow.data_origin === "LIVE",
          created_at: lastRow.created_at,
          submission_date: lastRow.submission_date,
          grievance_id: lastRow.grievance_id,
        })
      : null;
  const grievanceIds = rows.map((r) => r.grievance_id);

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
    if (log.action === CHECKLIST_ACTION) continue; // Ticks would crowd out the case history.
    if (log.action === "IDENTITY_UNMASKED") {
      unmaskCountByGrv.set(
        log.grievance_id,
        (unmaskCountByGrv.get(log.grievance_id) ?? 0) + 1
      );
    }
    const existing = logsByGrv.get(log.grievance_id) ?? [];
    if (existing.length < 6) {
      existing.push({ ...log, arguments: {}, result: {} });
      logsByGrv.set(log.grievance_id, existing);
    }
  }

  const visibleGroups = new Set(
    rows
      .filter((r) => !r.identity_hiding && !r.sensitive)
      .flatMap((r) => incidentByGrv.get(r.grievance_id)?.map((l) => l.incident_id) ?? [])
  );
  const peersByGroup = new Map<string, IncidentPeer[]>();
  const peerIds = [...incidentByGrv]
    .filter(([, links]) => links.some((l) => visibleGroups.has(l.incident_id)))
    .map(([id]) => id);
  if (peerIds.length) {
    const { data: peers } = await supabase
      .from("grievances")
      .select(
        "grievance_id,language,normalized_locality,category_id,submission_date,data_origin"
      )
      .in("grievance_id", peerIds.slice(0, 200))
      .eq("identity_hiding", false)
      .eq("sensitive", false);
    for (const peer of (peers ?? []) as IncidentPeer[]) {
      for (const link of incidentByGrv.get(peer.grievance_id) ?? []) {
        const list = peersByGroup.get(link.incident_id) ?? [];
        list.push({
          grievance_id: peer.grievance_id,
          language: peer.language,
          normalized_locality: peer.normalized_locality,
          category_id: peer.category_id,
          submission_date: peer.submission_date,
          data_origin: peer.data_origin,
        });
        peersByGroup.set(link.incident_id, list);
      }
    }
  }

  const latestOutboxByGrv = new Map<string, OfficerOutboxSummary>();
  for (const ob of (outboxData ?? []) as OfficerOutboxSummary[]) {
    if (!latestOutboxByGrv.has(ob.grievance_id)) {
      latestOutboxByGrv.set(ob.grievance_id, ob);
    }
  }

  // Words that came from the citizen, or were written from theirs, are cleaned in one call.
  const open = rows.filter((row) => !row.identity_hiding && !row.sensitive);
  const words = await hideCitizen(
    supabase,
    open.flatMap((row) => CITIZEN_WORDS.map((key) => ({ report: row.grievance_id, text: row[key] })))
  );
  const cleaned = new Map(
    open.map((row, i) => [
      row.grievance_id,
      Object.fromEntries(
        CITIZEN_WORDS.map((key, k) => [key, row[key] === null ? null : words[i * CITIZEN_WORDS.length + k]!])
      ),
    ])
  );

  const items: OfficerQueueItem[] = await Promise.all(
    rows.map(async (row) => {
      const catInfo = row.category_id ? catMap.get(row.category_id) : undefined;
      const targetDeptId = row.department_id ?? catInfo?.responsible_department_id ?? null;
      const deptInfo = targetDeptId ? deptMap.get(targetDeptId) : undefined;
      const slaAssessment = (await assess(row)) ?? null;
      return {
        ...row,
        ...cleaned.get(row.grievance_id),
        identity_hiding: row.sensitive || row.identity_hiding,
        ...(row.identity_hiding || row.sensitive
          ? {
              decision_evidence: undefined,
              summary_en: null,
              officer_rationale: null,
              citizen_ack: null,
              missing_fields: [],
              broad_location_locality: null,
              broad_location_taluka: null,
              normalized_locality: null,
              normalized_taluka: null,
            }
          : {}),
        complaint_text:
          row.identity_hiding || row.sensitive
            ? REDACTED_COMPLAINT_PLACEHOLDER
            : cleaned.get(row.grievance_id)!.complaint_text!,
        department_name: row.department_id
          ? (deptMap.get(row.department_id)?.department_name ?? null)
          : null,
        recommended_department_id: targetDeptId,
        recommended_department_name:
          deptInfo?.department_name ?? catInfo?.responsible_department ?? null,
        mock_webhook_id: deptInfo?.mock_webhook_id ?? null,
        incident_links: (incidentByGrv.get(row.grievance_id) ?? []).map((link) => ({
          ...link,
          peers:
            row.identity_hiding || row.sensitive
              ? []
              : (peersByGroup.get(link.incident_id) ?? []),
        })),
        last_reveal: (logsData ?? []).find(
          (log) => log.grievance_id === row.grievance_id && log.action === "IDENTITY_UNMASKED"
        )?.created_at,
        sla_assessment: slaAssessment,
        recent_action_logs: logsByGrv.get(row.grievance_id) ?? [],
        unmask_events_count: unmaskCountByGrv.get(row.grievance_id) ?? 0,
        latest_outbox: latestOutboxByGrv.get(row.grievance_id) ?? null,
        langfuse_trace_url: buildLangfuseTraceUrl(row.trace_id),
      };
    })
  );

  items.sort((a, b) => {
    if (top) return top.indexOf(a.grievance_id) - top.indexOf(b.grievance_id);
    return compareQueueOrder(a, b);
  });

  const talukaHotspots = [...talukaCounts.entries()]
    .map(([name, count]) => ({ taluka: name, count }))
    .sort((a, b) => b.count - a.count || a.taluka.localeCompare(b.taluka));

  return {
    filter,
    offset,
    limit,
    has_more: hasMore,
    next_cursor: nextCursor,
    ...(includeTotal && count!=null ? {total:count}:{}),
    kpis: {
      needs_review: needsReviewCount,
      sla_risk: riskIds.length,
      sensitive: sensitiveCount,
      repeat: repeatCount,
      all: allMeta.length,
    },
    taluka_hotspots: talukaHotspots,
    departments: [...deptMap.values()],
    items,
  };
}
