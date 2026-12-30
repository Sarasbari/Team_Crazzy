/** What an officer needs to know about a case beside its own text. Pure rules, so each verdict is explainable. */
import { analyzeHotspots, type HotspotReport } from "./hotspots";

export type Turn = "yours" | "waiting" | "done";

export interface TurnCase {
  stage: string;
  checks?: readonly { mine: boolean; ready: boolean; outcome: string | null }[] | null;
}

/** Stages where the case cannot move until an officer decides. */
const OFFICER_STAGES = new Set(["ROUTING", "MISROUTED", "VERIFY", "DISPUTED", "APPEAL"]);
/** The duplicate engine's high-confidence band. */
const STRONG_SCORE = 0.85;
const DAY_MS = 86_400_000;

export function officerTurn(row: TurnCase, actions: readonly string[]): Turn {
  if (row.stage === "CLOSED") return "done";
  const checkDue = row.checks?.some((check) => check.mine && check.ready && !check.outcome);
  return OFFICER_STAGES.has(row.stage) || actions.includes("ADMIN_CLOSE") || checkDue ? "yours" : "waiting";
}

/** Stages where a case waits for the department to put a field worker on it. */
const DEPARTMENT_STAGES = new Set(["ASSIGNED", "ACKNOWLEDGED", "BLOCKED"]);

export function departmentTurn(stage: string): Turn {
  if (stage === "CLOSED") return "done";
  return DEPARTMENT_STAGES.has(stage) ? "yours" : "waiting";
}

export function overdueDays(due: string, nowMs: number): number {
  const late = nowMs - Date.parse(due);
  return late > 0 ? Math.ceil(late / DAY_MS) : 0;
}

export interface GroupMember {
  report: string;
  incident: string;
  status: "CANDIDATE" | "CONFIRMED" | "REJECTED";
  score: number;
}

export interface SameMatch {
  report: string;
  match: "strong" | "possible" | "confirmed" | "nearby";
  meters?: number;
}

const ORDER: Record<SameMatch["match"], number> = { strong: 0, possible: 1, confirmed: 2, nearby: 3 };

/** Other reports of the same fault: this report's groups, then GPS neighbours not already in one. */
export function sameReports(
  report: string,
  members: readonly GroupMember[],
  nearby: readonly { report: string; meters: number }[],
): SameMatch[] {
  const mine = new Set(members.filter((m) => m.report === report && m.status !== "REJECTED").map((m) => m.incident));
  const meters = new Map(nearby.map((n) => [n.report, n.meters]));
  const found = new Map<string, SameMatch>();
  for (const member of members) {
    if (member.report === report || member.status === "REJECTED" || !mine.has(member.incident)) continue;
    const match = member.status === "CONFIRMED" ? "confirmed" : member.score >= STRONG_SCORE ? "strong" : "possible";
    found.set(member.report, { report: member.report, match, meters: meters.get(member.report) });
  }
  for (const near of nearby) {
    if (near.report !== report && !found.has(near.report)) {
      found.set(near.report, { report: near.report, match: "nearby", meters: near.meters });
    }
  }
  return [...found.values()].sort((a, b) => ORDER[a.match] - ORDER[b.match] || a.report.localeCompare(b.report));
}

export interface ReturnedReport {
  report: string;
  repaired: string;
  /** Days between that repair and this report's incident. */
  days: number;
}

/** Earlier repaired reports of the problem this report brought back, newest repair first. */
export function returnedReports(report: string, area: readonly HotspotReport[], today: string): ReturnedReport[] {
  for (const spot of analyzeHotspots([...area], today).recurring) {
    const at = spot.incidents.findIndex((incident) => incident.reports.some((r) => r.report === report));
    if (at < 1) continue;
    const since = spot.incidents[at]!.firstFiled;
    return spot.incidents
      .slice(0, at)
      .flatMap((incident) => incident.reports)
      .filter((r): r is HotspotReport & { repaired: string } => !!r.repaired)
      .map((r) => ({ report: r.report, repaired: r.repaired, days: Math.max(0, Math.round((Date.parse(since) - Date.parse(r.repaired)) / DAY_MS)) }))
      .sort((a, b) => b.repaired.localeCompare(a.repaired));
  }
  return [];
}
