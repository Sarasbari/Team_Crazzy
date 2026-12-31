/**
 * Formal 30-day appellate window helper (Task 8).
 *
 * Proposed policy pending owner approval:
 * - Citizens may appeal a final decision from `decidedAt` until 30 calendar days
 *   later in `Asia/Kolkata`, EXCLUDING the exact cutoff instant.
 * - Distinct from repair disputes (unresolved fix) and recurrences (linked report).
 */

const KOLKATA_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const APPEAL_WINDOW_DAYS = 30;

export function computeAppealCutoffUtc(finalDecisionAt: Date): Date {
  // Shift into Asia/Kolkata wall clock, advance 30 calendar days, shift back to UTC.
  const istMs = finalDecisionAt.getTime() + KOLKATA_OFFSET_MS;
  const istDate = new Date(istMs);
  istDate.setUTCDate(istDate.getUTCDate() + APPEAL_WINDOW_DAYS);
  return new Date(istDate.getTime() - KOLKATA_OFFSET_MS);
}

export function isWithinAppealWindow(params: {
  finalDecisionAt: Date;
  now?: Date;
}): { allowed: boolean; cutoff: Date; reason?: string } {
  const now = params.now ?? new Date();
  const cutoff = computeAppealCutoffUtc(params.finalDecisionAt);

  if (now.getTime() < params.finalDecisionAt.getTime()) {
    return { allowed: false, cutoff, reason: "APPEAL_BEFORE_DECISION" };
  }
  // Excludes the exact cutoff instant per Task 8 spec.
  if (now.getTime() >= cutoff.getTime()) {
    return { allowed: false, cutoff, reason: "APPEAL_WINDOW_EXPIRED" };
  }
  return { allowed: true, cutoff };
}

export function appealDeadlineFrom(filedAt: Date): Date {
  return new Date(filedAt.getTime() + APPEAL_WINDOW_DAYS * DAY_MS);
}
