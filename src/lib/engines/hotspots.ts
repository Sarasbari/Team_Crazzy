/**
 * Which problems come back after a repair. Fixed rules, so every verdict can be explained.
 * Several reports of one problem are one incident; only a new incident after a repair is a return.
 */

/** A return counts only if it is filed within this many days of the earlier repair. */
export const RETURN_WINDOW_DAYS = 365;
/** Unrepaired reports this far apart are not assumed to be the same incident. */
const OPEN_GAP_DAYS = 90;
const DAY_MS = 86_400_000;

export type HotspotFamily = "water-road" | "drainage" | "same";

export interface HotspotReport {
  report: string;
  category: string;
  categoryName: string;
  taluka: string;
  locality: string;
  origin: string;
  /** YYYY-MM-DD */
  filed: string;
  /** YYYY-MM-DD, or null while no repair is recorded. */
  repaired: string | null;
  /** Set when an officer has confirmed reports as duplicates. */
  incident: string | null;
}

export interface Incident {
  reports: HotspotReport[];
  firstFiled: string;
  repaired: string | null;
  /** Days between the previous incident's repair and this one; null for the first. */
  daysAfterRepair: number | null;
}

export interface Hotspot {
  /** Names the exact set of cases, so a new case asks for a new review. */
  key: string;
  taluka: string;
  locality: string;
  family: HotspotFamily;
  incidents: Incident[];
}

export interface HotspotAnalysis {
  /** Came back after a repair. */
  recurring: Hotspot[];
  /** Several reports, one incident: shown to explain why it is not flagged. */
  single: Hotspot[];
}

/** A leaking pipe damages roads and disturbs supply, so these are read together. */
export function familyOf(category: string): HotspotFamily {
  if (["C001", "C003", "C004", "C005"].includes(category)) return "water-road";
  if (["C008", "C027"].includes(category)) return "drainage";
  return "same";
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/** Splits one area's reports, oldest first, into separate incidents. */
export function groupIncidents(reports: HotspotReport[]): Incident[] {
  const sorted = [...reports].sort((a, b) => a.filed.localeCompare(b.filed) || a.report.localeCompare(b.report));
  const groups: { reports: HotspotReport[]; repaired: string | null }[] = [];
  for (const row of sorted) {
    const confirmed = row.incident && groups.find((g) => g.reports.some((r) => r.incident === row.incident));
    const last = groups.at(-1);
    const joinsLast =
      last &&
      (last.repaired
        ? row.filed <= last.repaired
        : days(last.reports.at(-1)!.filed, row.filed) <= OPEN_GAP_DAYS);
    const target = confirmed || (joinsLast ? last : null);
    if (target) {
      target.reports = [...target.reports, row];
      target.repaired = later(target.repaired, row.repaired);
    } else groups.push({ reports: [row], repaired: row.repaired });
  }
  return groups.map((group, index) => {
    const firstFiled = group.reports[0]!.filed;
    const before = index ? groups[index - 1]!.repaired : null;
    return { ...group, firstFiled, daysAfterRepair: before ? Math.max(0, days(before, firstFiled)) : null };
  });
}

/** The latest run of incidents in which each one followed a repair of the one before. */
function returningRun(incidents: Incident[]): Incident[] {
  let start = incidents.length - 1;
  while (start > 0) {
    const gap = incidents[start]!.daysAfterRepair;
    if (gap === null || gap > RETURN_WINDOW_DAYS) break;
    start -= 1;
  }
  return incidents.slice(start);
}

export function analyzeHotspots(rows: HotspotReport[], today: string): HotspotAnalysis {
  const areas = new Map<string, HotspotReport[]>();
  for (const row of rows) {
    const family = familyOf(row.category);
    const id = [row.origin, row.taluka, row.locality, family === "same" ? row.category : family]
      .join("|")
      .toLowerCase();
    areas.set(id, [...(areas.get(id) ?? []), row]);
  }

  const recurring: Hotspot[] = [];
  const single: Hotspot[] = [];
  for (const [id, reports] of areas) {
    const incidents = groupIncidents(reports);
    // Old history alone is not a current problem.
    if (days(incidents.at(-1)!.firstFiled, today) > RETURN_WINDOW_DAYS) continue;
    const run = returningRun(incidents);
    const shown = run.length > 1 ? run : [incidents.at(-1)!];
    const cases = shown.flatMap((i) => i.reports.map((r) => r.report));
    if (cases.length < 2) continue;
    const first = shown[0]!.reports[0]!;
    const hotspot: Hotspot = {
      key: id + ":" + [...cases].sort().join(","),
      taluka: first.taluka,
      locality: first.locality,
      family: familyOf(first.category),
      incidents: run.length > 1 ? shown : [{ ...shown[0]!, daysAfterRepair: null }],
    };
    (run.length > 1 ? recurring : single).push(hotspot);
  }

  const latest = (h: Hotspot) => h.incidents.at(-1)!.firstFiled;
  const kinds = (h: Hotspot) => new Set(h.incidents.flatMap((i) => i.reports.map((r) => r.category))).size;
  const size = (h: Hotspot) => h.incidents.reduce((n, i) => n + i.reports.length, 0);
  recurring.sort(
    (a, b) => b.incidents.length - a.incidents.length || kinds(b) - kinds(a) || latest(b).localeCompare(latest(a)),
  );
  single.sort((a, b) => size(b) - size(a) || latest(b).localeCompare(latest(a)));
  return { recurring, single };
}

/**
 * The officer decision that covers a pattern. A pattern is keyed by its reports, so a new
 * report changes the key: the earlier decision still counts, with the newer reports named.
 */
export function matchReview<T extends { key: string }>(
  spot: Hotspot,
  reviews: T[],
): { review: T; newReports: string[] } | null {
  const area = (key: string) => key.slice(0, key.lastIndexOf(":"));
  const current = spot.incidents.flatMap((i) => i.reports.map((r) => r.report));
  let best: { review: T; newReports: string[] } | null = null;
  for (const review of reviews) {
    if (area(review.key) !== area(spot.key)) continue;
    const seen = new Set(review.key.slice(review.key.lastIndexOf(":") + 1).split(","));
    const newReports = current.filter((id) => !seen.has(id));
    if (newReports.length === current.length) continue;
    if (!best || newReports.length < best.newReports.length) best = { review, newReports };
  }
  return best;
}
