import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Opaque, integrity-checked keyset cursor for global officer queue ordering (Task 2).
 *
 * Canonical SQL sort order (version `v2`):
 *   data_origin ASC ("LIVE" sorts before "SYNTHETIC_DEMO"),
 *   created_at DESC, submission_date DESC, grievance_id DESC
 *
 * Every cursor binds filter, taluka, search and sort version so switching filters
 * rejects stale cursors with INVALID_CURSOR instead of skipping/duplicating rows.
 */

export const QUEUE_SORT_VERSION = "v2" as const;

export interface QueueCursorPayload {
  v: typeof QUEUE_SORT_VERSION;
  filter: string;
  taluka: string;
  search: string;
  live: boolean;
  created_at: string;
  submission_date: string;
  grievance_id: string;
}

function cursorSecret(): string {
  return (
    process.env.QUEUE_CURSOR_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "nivaran-local-cursor-key"
  );
}

function sign(encoded: string): string {
  return createHmac("sha256", cursorSecret()).update(encoded).digest("base64url");
}

export function encodeQueueCursor(payload: QueueCursorPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

export function decodeQueueCursor(
  cursor: string,
  expected: { filter: string; taluka: string; search: string }
): QueueCursorPayload | null {
  if (!cursor || typeof cursor !== "string") return null;
  const parts = cursor.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = sign(encoded);
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<QueueCursorPayload>;
    if (
      parsed.v !== QUEUE_SORT_VERSION ||
      parsed.filter !== expected.filter ||
      parsed.taluka !== expected.taluka ||
      parsed.search !== expected.search ||
      typeof parsed.live !== "boolean" ||
      typeof parsed.created_at !== "string" ||
      typeof parsed.submission_date !== "string" ||
      typeof parsed.grievance_id !== "string" ||
      !/^GRV-\d{5,}$/.test(parsed.grievance_id)
    ) {
      return null;
    }
    return parsed as QueueCursorPayload;
  } catch {
    return null;
  }
}

export interface SortableQueueRow {
  grievance_id: string;
  data_origin: string;
  created_at: string;
  submission_date: string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Deterministic comparator matching SQL `data_origin ASC, created_at DESC, submission_date DESC, grievance_id DESC`.
 */
export function compareQueueOrder(a: SortableQueueRow, b: SortableQueueRow): number {
  const aLive = a.data_origin === "LIVE" ? 1 : 0;
  const bLive = b.data_origin === "LIVE" ? 1 : 0;
  if (aLive !== bLive) return bLive - aLive;
  if (a.created_at !== b.created_at) return compareText(b.created_at, a.created_at);
  if (a.submission_date !== b.submission_date) {
    return compareText(b.submission_date, a.submission_date);
  }
  return compareText(b.grievance_id, a.grievance_id);
}

/**
 * Filter predicate equivalent to Postgres tuple comparison strictly after `cursor`.
 */
export function isStrictlyAfterCursor(
  row: SortableQueueRow,
  cursor: QueueCursorPayload
): boolean {
  const cursorRow: SortableQueueRow = {
    data_origin: cursor.live ? "LIVE" : "SYNTHETIC_DEMO",
    created_at: cursor.created_at,
    submission_date: cursor.submission_date,
    grievance_id: cursor.grievance_id,
  };
  return compareQueueOrder(row, cursorRow) > 0;
}

function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Builds the PostgREST logic-tree filter for rows strictly after `cursor`
 * under the canonical queue order, so keyset pagination happens in SQL and
 * does not depend on fetching/filtering the table in application memory.
 *
 * Pass the result to `supabase.from(...).or(...)`.
 */
export function buildQueueCursorFilter(cursor: QueueCursorPayload): string {
  const createdAt = quotePostgrestValue(cursor.created_at);
  const submissionDate = quotePostgrestValue(cursor.submission_date);
  const grievanceId = quotePostgrestValue(cursor.grievance_id);

  // Same timestamp/date tie-breakers in descending order:
  // created_at DESC, then submission_date DESC, then grievance_id DESC.
  const after = `or(created_at.lt.${createdAt},and(created_at.eq.${createdAt},or(submission_date.lt.${submissionDate},and(submission_date.eq.${submissionDate},grievance_id.lt.${grievanceId}))))`;

  if (cursor.live) {
    // LIVE rows must be after the cursor; all SYNTHETIC_DEMO rows sort after LIVE.
    return `and(data_origin.eq."LIVE",${after}),data_origin.eq."SYNTHETIC_DEMO"`;
  }
  return `and(data_origin.eq."SYNTHETIC_DEMO",${after})`;
}
