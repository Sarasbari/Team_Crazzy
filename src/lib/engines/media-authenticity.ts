/**
 * 3-lane media authenticity evaluator for citizen & crew uploads (Task 7).
 *
 * Non-negotiable fairness invariants:
 * - Missing EXIF / metadata alone can NEVER trigger RETAKE_LIVE or rejection.
 * - Vision AI risk score is strictly a human-review signal, never an auto-reject.
 * - Cross-case reuse never reveals the other case's ID, text, or owner.
 * - Same-case retries (same grievanceId + purpose) are allowed idempotently.
 */

export type AuthenticityState = "PASS" | "REVIEW_HUMAN" | "RETAKE_LIVE";
export type ExifStatus = "PRESENT" | "MISSING" | "INVALID" | "UNVERIFIABLE" | "UNKNOWN";
export type C2paStatus = "VALID" | "INVALID" | "MISSING" | "UNVERIFIABLE" | "UNKNOWN";

export interface AuthenticityCandidateMatch {
  grievance_id: string | null;
  sha256: string;
  phash: bigint | null;
}

export interface MediaAuthenticityInput {
  grievanceId: string | null;
  sha256: string;
  phash: bigint | null;
  exifStatus: ExifStatus;
  c2paStatus: C2paStatus;
  capturedAt?: Date | null;
  submittedAt?: Date;
  distanceMeters?: number | null;
  visionSyntheticRisk?: number | null;
  existingMatches?: readonly AuthenticityCandidateMatch[];
  reviewerRequestedRetake?: boolean;
  reviewerReason?: string | null;
}

export interface MediaAuthenticityResult {
  state: AuthenticityState;
  score: number;
  reasons: string[];
  exact_cross_case_reuse: boolean;
  near_cross_case_match: boolean;
}

const NEAR_DUPLICATE_HAMMING_THRESHOLD = 6;
const MAX_CAPTURE_AGE_DAYS = 30;
const MAX_DISTANCE_METERS = 2_000;

export function phashHammingDistance(a: bigint, b: bigint): number {
  let xor = a ^ b;
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

export function evaluateMediaAuthenticity(
  input: MediaAuthenticityInput
): MediaAuthenticityResult {
  const reasons: string[] = [];
  let risk = 0;
  let exactReuse = false;
  let nearMatch = false;

  if (input.reviewerRequestedRetake) {
    return {
      state: "RETAKE_LIVE",
      score: 1,
      reasons: [input.reviewerReason?.trim() || "Reviewer requested a fresh live photo."],
      exact_cross_case_reuse: false,
      near_cross_case_match: false,
    };
  }

  for (const match of input.existingMatches ?? []) {
    const sameCase = Boolean(input.grievanceId && match.grievance_id === input.grievanceId);
    if (sameCase) continue;
    if (match.sha256.toLowerCase() === input.sha256.toLowerCase()) {
      exactReuse = true;
      risk = Math.max(risk, 0.85);
      reasons.push("Exact photo reused from a different complaint (private reference).");
    } else if (
      input.phash !== null &&
      match.phash !== null &&
      phashHammingDistance(input.phash, match.phash) <= NEAR_DUPLICATE_HAMMING_THRESHOLD
    ) {
      nearMatch = true;
      risk = Math.max(risk, 0.65);
      reasons.push("Visually similar photo matches an earlier complaint (human check).");
    }
  }

  if (input.c2paStatus === "INVALID") {
    risk = Math.max(risk, 0.75);
    reasons.push("Content provenance signature is invalid or tampered.");
  } else if (input.c2paStatus === "VALID") {
    risk = Math.max(0, risk - 0.15);
  }

  if (input.exifStatus === "INVALID") {
    risk = Math.max(risk, 0.45);
    reasons.push("Image metadata appears malformed.");
  } else if (input.exifStatus === "MISSING" || input.exifStatus === "UNVERIFIABLE") {
    // Fair civic invariant: missing EXIF alone NEVER rejects a report.
    reasons.push("Camera metadata unavailable; proceed without penalizing citizen.");
  }

  const submittedAt = input.submittedAt ?? new Date();
  if (input.capturedAt) {
    const ageDays = (submittedAt.getTime() - input.capturedAt.getTime()) / 86_400_000;
    if (ageDays > MAX_CAPTURE_AGE_DAYS) {
      risk = Math.max(risk, 0.55);
      reasons.push(`Capture timestamp predates submission by more than ${MAX_CAPTURE_AGE_DAYS} days.`);
    } else if (ageDays < -1) {
      risk = Math.max(risk, 0.5);
      reasons.push("Capture timestamp is in the future relative to submission.");
    }
  }

  if (
    typeof input.distanceMeters === "number" &&
    Number.isFinite(input.distanceMeters) &&
    input.distanceMeters > MAX_DISTANCE_METERS
  ) {
    risk = Math.max(risk, 0.55);
    reasons.push(`Photo location differs from reported spot by >${MAX_DISTANCE_METERS}m.`);
  }

  if (
    typeof input.visionSyntheticRisk === "number" &&
    Number.isFinite(input.visionSyntheticRisk) &&
    input.visionSyntheticRisk >= 0.7
  ) {
    risk = Math.max(risk, Math.min(0.85, input.visionSyntheticRisk));
    reasons.push("Automated visual check flagged possible editing/synthetic imagery for human review.");
  }

  // Only a reviewer explicitly requests RETAKE_LIVE; automated signals route to REVIEW_HUMAN.
  const state: AuthenticityState =
    exactReuse || nearMatch || risk >= 0.45 ? "REVIEW_HUMAN" : "PASS";

  return {
    state,
    score: Math.round(Math.max(0, Math.min(1, risk)) * 1000) / 1000,
    reasons,
    exact_cross_case_reuse: exactReuse,
    near_cross_case_match: nearMatch,
  };
}
