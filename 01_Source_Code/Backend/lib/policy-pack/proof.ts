/**
 * One tile per open report: what an update would do, what it did, and whether
 * the database agrees with the rules in force. Pure: nothing is read or written.
 */
import { evaluatePolicyCase } from "./evaluate";
import { localRuleKey, type LocalRule, type PolicyCategory, type PolicyDepartment, type PolicyField, type PolicySnapshot } from "./parse";

export type Effect = "held" | "department" | "deadline" | "question" | "same";

export interface CaseState {
  report: string;
  categoryId: string;
  taluka: string;
  submittedOn: string;
  answers: Record<string, unknown>;
  departmentId: string | null;
  slaDays: number | null;
  /** Calendar day in India, or "" when the report has no deadline. */
  dueOn: string;
  missing: unknown;
  /** Sensitive or identity-hiding: never say what it is about or where. */
  protected: boolean;
}

export interface Side {
  departmentId: string | null;
  dueOn: string;
  slaDays: number | null;
  missing: string[];
}

export interface Tile {
  report: string;
  effect: Effect;
  before: Side;
  after: Side;
  /** Protected, or no longer open so it cannot be told: no subject, place or desk. */
  hidden: boolean;
  categoryId: string | null;
  taluka: string | null;
  /** A rule for this category in this taluka decided it, not the general one. */
  local: boolean;
  review: boolean;
  held: string | null;
}

export interface DecisionRow {
  report: string;
  held: string | null;
  previous: { department: string | null; slaDays: number | null; dueAt: string | null; missing: unknown };
  decision: {
    categoryId: string;
    departmentId: string;
    slaDays: number;
    dueOn: string;
    missingFields: string[];
    invalidFields: string[];
    reviewReasons: string[];
  } | null;
}

export interface Verification {
  checked: number;
  matches: number;
  held: number;
  mismatched: string[];
}

/** The shape `policy_versions.snapshot` is stored in. */
export interface StoredSnapshot {
  version: number;
  departments: PolicyDepartment[];
  categories: PolicyCategory[];
  fields: PolicyField[];
  localRules: (LocalRule & { categoryId: string; taluka: string })[];
}

export function storedSnapshot(stored: StoredSnapshot): PolicySnapshot {
  return {
    version: stored.version,
    departments: new Map(stored.departments.map((d) => [d.id, d])),
    categories: new Map(stored.categories.map((c) => [c.id, c])),
    fields: new Map(stored.fields.map((f) => [f.id, f])),
    localRules: new Map(stored.localRules.map(({ categoryId, taluka, ...rule }) => [localRuleKey(categoryId, taluka), rule])),
  };
}

/** Older rows store "nothing missing" as an empty object rather than a list. */
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

function effectOf(before: Side, after: Side, held: string | null): Effect {
  if (held) return "held";
  if (before.departmentId !== after.departmentId) return "department";
  if (before.dueOn !== after.dueOn || before.slaDays !== after.slaDays) return "deadline";
  return [...before.missing].sort().join() !== [...after.missing].sort().join() ? "question" : "same";
}

function subject(snapshot: PolicySnapshot | null, item: CaseState | undefined, categoryId: string | null) {
  const hidden = !item || item.protected;
  return {
    hidden,
    categoryId: hidden ? null : categoryId,
    taluka: hidden ? null : item.taluka,
    local: !hidden && !!categoryId && !!snapshot?.localRules.has(localRuleKey(categoryId, item.taluka)),
  };
}

/** The department and the open questions give a subject away. Applied after the effect is worked out. */
function veil(tile: Tile): Tile {
  if (!tile.hidden) return tile;
  const blank = (side: Side): Side => ({ ...side, departmentId: null, missing: [] });
  return { ...tile, before: blank(tile.before), after: blank(tile.after) };
}

const sideOf = (item: CaseState): Side => ({
  departmentId: item.departmentId,
  dueOn: item.dueOn,
  slaDays: item.slaDays,
  missing: list(item.missing),
});

/** A report as it stands, with nothing to compare it to. */
export function standing(snapshot: PolicySnapshot | null, item: CaseState): Tile {
  const side = sideOf(item);
  return veil({
    report: item.report,
    effect: "same",
    before: side,
    after: side,
    ...subject(snapshot, item, item.categoryId),
    review: false,
    held: null,
  });
}

/** What applying this snapshot would do to each open report. */
export function rehearse(snapshot: PolicySnapshot, cases: readonly CaseState[]): Tile[] {
  return cases.map((item) => {
    if (!snapshot.categories.has(item.categoryId))
      return { ...standing(snapshot, item), effect: "held", held: "CATEGORY_NOT_IN_VERSION" };
    const decision = evaluatePolicyCase(snapshot, item);
    const before = sideOf(item);
    const after: Side = {
      departmentId: decision.departmentId,
      dueOn: decision.dueOn,
      slaDays: decision.slaDays,
      missing: [...decision.missingFields, ...decision.invalidFields],
    };
    return veil({
      report: item.report,
      effect: effectOf(before, after, null),
      before,
      after,
      ...subject(snapshot, item, item.categoryId),
      review: decision.reviewRequired,
      held: null,
    });
  });
}

/** Deadlines are calendar days in India. */
const indiaDay = (at: string | null) => (at ? new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");

/** What an update did, from the record it kept. */
export function fromDecisions(
  rows: readonly DecisionRow[],
  snapshot: PolicySnapshot | null,
  cases: readonly CaseState[],
): Tile[] {
  const open = new Map(cases.map((item) => [item.report, item]));
  return rows.map(({ report, held, previous, decision }) => {
    const before: Side = {
      departmentId: previous.department,
      dueOn: indiaDay(previous.dueAt),
      slaDays: previous.slaDays,
      missing: list(previous.missing),
    };
    const after: Side = decision
      ? {
          departmentId: held ? before.departmentId : decision.departmentId,
          dueOn: decision.dueOn,
          slaDays: decision.slaDays,
          missing: [...decision.missingFields, ...decision.invalidFields],
        }
      : before;
    return veil({
      report,
      effect: effectOf(before, after, held),
      before,
      after,
      ...subject(snapshot, open.get(report), decision?.categoryId ?? open.get(report)?.categoryId ?? null),
      review: !!decision?.reviewReasons.length,
      held,
    });
  });
}

/** Re-reads the database: does each open report sit where the rules put it? */
export function verifyCases(
  snapshot: PolicySnapshot,
  cases: readonly CaseState[],
  held: ReadonlySet<string>,
): Verification {
  const mismatched: string[] = [];
  let matches = 0;
  let waiting = 0;
  for (const tile of rehearse(snapshot, cases)) {
    if (held.has(tile.report) || tile.held) waiting++;
    else if (tile.effect === "department" || tile.effect === "deadline") mismatched.push(tile.report);
    else matches++;
  }
  return { checked: cases.length, matches, held: waiting, mismatched };
}
