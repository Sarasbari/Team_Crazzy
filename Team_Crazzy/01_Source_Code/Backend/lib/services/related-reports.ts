/**
 * Related reports for the officer desk. Every lookup starts from cases the officer's own
 * queue returned, and never shows protected, other-district or other-source reports.
 */
import type { Desk, Related, Row } from "@/components/resolution/model";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { HotspotReport } from "@/lib/engines/hotspots";
import { earlierReports, returnedReports, sameReports, villageOf, type GroupMember } from "@/lib/engines/related-reports";
import { logEvent } from "@/lib/observability/logger";
import { hideCitizen } from "@/lib/privacy/citizen";
import { reviewIncidentMember } from "./incident-review";
import { resolutionRpc } from "./resolution";

const FIELDS =
  "grievance_id,category_id,normalized_locality,normalized_taluka,data_origin,sensitive,identity_hiding,submission_date,resolution_date,status";
/** Keeps an `in` filter inside a safe request length. */
const BATCH = 150;
const PAGE = 1000;
/** Earlier reports listed on the card; the rest are only counted. */
const EARLIER_SHOWN = 5;

interface Grievance {
  grievance_id: string;
  category_id: string | null;
  normalized_locality: string | null;
  normalized_taluka: string | null;
  data_origin: string;
  sensitive: boolean;
  identity_hiding: boolean;
  submission_date: string;
  resolution_date: string | null;
  status: string;
  summary_en?: string | null;
  complaint_text?: string | null;
}
interface CaseRow {
  report: string;
  district: string;
  stage: string;
}

function checked<T>(result: { data: unknown; error: { code?: string; message: string } | null }): T[] {
  if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
  return (result.data ?? []) as T[];
}

async function inBatches<T>(values: string[], read: (batch: string[]) => PromiseLike<Parameters<typeof checked>[0]>) {
  const batches = Array.from({ length: Math.ceil(values.length / BATCH) }, (_, i) =>
    values.slice(i * BATCH, (i + 1) * BATCH),
  );
  return (await Promise.all(batches.map(read))).flatMap((result) => checked<T>(result));
}

/** Every report from a village, however the place was typed; the database returns one page per read. */
async function reportsIn(village: string): Promise<Grievance[]> {
  const rows: Grievance[] = [];
  const pattern = "%" + village.replace(/[\\%_]/g, "\\$&") + "%";
  for (let start = 0; ; start += PAGE) {
    const page = checked<Grievance>(
      await getSupabaseAdmin()
        .from("grievances")
        .select(FIELDS)
        .ilike("normalized_locality", pattern)
        .eq("sensitive", false)
        .eq("identity_hiding", false)
        .not("category_id", "is", null)
        .order("grievance_id")
        .range(start, start + PAGE - 1),
    );
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

async function lookup(district: string, rows: readonly Row[]): Promise<Map<string, Related>> {
  const db = getSupabaseAdmin();
  const ids = rows.filter((row) => !row.protected).map((row) => row.report);
  if (!ids.length) return new Map();

  const own = await inBatches<{ incident_id: string }>(ids, (batch) =>
    db.from("incident_members").select("incident_id").in("grievance_id", batch).neq("link_status", "REJECTED"),
  );
  const incidents = [...new Set(own.map((m) => m.incident_id))];
  const members = (
    await inBatches<{ incident_id: string; grievance_id: string; link_status: GroupMember["status"]; score_total: number }>(
      incidents,
      (batch) => db.from("incident_members").select("incident_id,grievance_id,link_status,score_total").in("incident_id", batch),
    )
  ).map((m) => ({ report: m.grievance_id, incident: m.incident_id, status: m.link_status, score: Number(m.score_total) }));

  const named = [...new Set([...ids, ...members.map((m) => m.report), ...rows.flatMap((r) => r.nearby?.map((n) => n.report) ?? [])])];
  const details = await inBatches<Grievance>(named, (batch) =>
    db.from("grievances").select(FIELDS + ",summary_en,complaint_text").in("grievance_id", batch),
  );
  const byId = new Map(details.map((g) => [g.grievance_id, g]));
  // Another citizen's words are shown here too, so their name comes out of each summary.
  const open = details.filter((g) => !g.sensitive && !g.identity_hiding);
  const words = await hideCitizen(db, open.map((g) => ({ report: g.grievance_id, text: g.summary_en || g.complaint_text })));
  const summaries = new Map(open.map((g, i) => [g.grievance_id, words[i]!.slice(0, 120)]));

  const villages = [...new Set(ids.map((id) => villageOf(byId.get(id)?.normalized_locality)).filter((x): x is string => !!x))];
  const area = [...new Map((await Promise.all(villages.map(reportsIn))).flat().map((g) => [g.grievance_id, g])).values()];

  const cases = new Map(
    (
      await inBatches<CaseRow>([...new Set([...named, ...area.map((g) => g.grievance_id)])], (batch) =>
        db.from("resolution_cases").select("report,district,stage").in("report", batch),
      )
    ).map((c) => [c.report, c]),
  );
  const visible = (other: Grievance | undefined, mine: Grievance): other is Grievance =>
    !!other &&
    !other.sensitive &&
    !other.identity_hiding &&
    other.data_origin === mine.data_origin &&
    (cases.get(other.grievance_id)?.district ?? district) === district;

  const today = new Date().toISOString().slice(0, 10);
  const found = new Map<string, Related>();
  for (const row of rows) {
    const mine = byId.get(row.report);
    if (row.protected || !mine) continue;
    const same = sameReports(row.report, members, row.nearby ?? []).flatMap((match) => {
      const other = byId.get(match.report);
      if (!visible(other, mine)) return [];
      return [{
        ...match,
        stage: cases.get(match.report)?.stage ?? null,
        locality: other.normalized_locality,
        filed: other.submission_date,
        summary: summaries.get(match.report) ?? "",
      }];
    });
    const village = villageOf(mine.normalized_locality);
    const taluka = mine.normalized_taluka;
    const inVillage = (g: Grievance) =>
      !!village &&
      villageOf(g.normalized_locality)?.toLowerCase() === village.toLowerCase() &&
      (!taluka || !g.normalized_taluka || g.normalized_taluka === taluka);
    const neighbours: HotspotReport[] = area
      .filter((g) => inVillage(g) && visible(g, mine))
      .map((g) => ({
        report: g.grievance_id,
        category: g.category_id!,
        categoryName: g.category_id!,
        // One spelling of the place, so the same village groups together.
        taluka: taluka ?? "",
        locality: village!,
        origin: g.data_origin,
        filed: g.submission_date.slice(0, 10),
        repaired: g.resolution_date?.slice(0, 10) ?? null,
        incident: members.find((m) => m.report === g.grievance_id && m.status === "CONFIRMED")?.incident ?? null,
      }));
    const returned = returnedReports(row.report, neighbours, today).map((item) => ({
      ...item,
      stage: cases.get(item.report)?.stage ?? null,
    }));
    const self = neighbours.find((n) => n.report === row.report);
    const shown = new Set([...same, ...returned].map((item) => item.report));
    const past = self ? earlierReports(self, neighbours, shown) : [];
    const earlier = past.slice(0, EARLIER_SHOWN).map((item) => ({
      report: item.report,
      filed: item.filed,
      repaired: item.repaired,
      stage: cases.get(item.report)?.stage ?? null,
      status: area.find((g) => g.grievance_id === item.report)!.status,
    }));
    found.set(row.report, { same, returned, earlier, earlierTotal: past.length, village });
  }
  return found;
}

/** Adds each officer queue row's related-report counts. */
export async function withRelated<T extends Desk>(desk: T): Promise<T> {
  if (desk.role !== "officer") return desk;
  const found = await lookup(desk.district, desk.cases);
  return {
    ...desk,
    cases: desk.cases.map((row) => {
      const related = found.get(row.report);
      return related ? { ...row, related: { same: related.same.length, returned: related.returned.length > 0 } } : row;
    }),
  };
}

/** The same, but a failed lookup leaves the queue usable without the counts. */
export async function attachRelated<T extends Desk>(desk: T): Promise<T> {
  try {
    return await withRelated(desk);
  } catch (error) {
    logEvent("warn", "resolution.related_unavailable", { code: (error as { code?: string }).code ?? null });
    return desk;
  }
}

const denied = () => Object.assign(new Error("Not available"), { code: "42501" });

async function officerCase(auth: string, report: string) {
  const desk = (await resolutionRpc(auth, "list", { filter: "all", offset: 0, limit: 10, search: report })) as Desk;
  const row = desk.cases.find((item) => item.report === report);
  if (desk.role !== "officer" || !row || row.protected) throw denied();
  return { desk, row };
}

export async function relatedDetail(auth: string, report: string): Promise<Related> {
  const { desk, row } = await officerCase(auth, report);
  return (await lookup(desk.district, [row])).get(report) ?? { same: [], returned: [], earlier: [], earlierTotal: 0, village: null };
}

/** "Same problem" confirms both reports; "Not the same" removes only the other one from the group. */
export async function reviewMatch(auth: string, report: string, other: string, status: "CONFIRMED" | "REJECTED") {
  const { desk, row } = await officerCase(auth, report);
  const match = (await lookup(desk.district, [row])).get(report)?.same.find((item) => item.report === other);
  if (!match || match.match === "nearby") throw denied();

  const db = getSupabaseAdmin();
  const rows = checked<{ incident_id: string; grievance_id: string; link_status: string }>(
    await db.from("incident_members").select("incident_id,grievance_id,link_status").in("grievance_id", [report, other]),
  ).filter((m) => m.link_status !== "REJECTED");
  const shared = rows.filter(
    (m) => m.grievance_id === other && rows.some((x) => x.grievance_id === report && x.incident_id === m.incident_id),
  );
  for (const { incident_id } of shared) {
    const targets = status === "REJECTED" ? [other] : [other, report];
    for (const target of targets) {
      if (rows.some((m) => m.incident_id === incident_id && m.grievance_id === target && m.link_status === status)) continue;
      await reviewIncidentMember(db, { incidentId: incident_id, report: target, status, note: null, member: desk.member });
    }
  }
  return relatedDetail(auth, report);
}
