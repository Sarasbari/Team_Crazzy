/** Facts about a photo taken with the in-app camera. Pure rules. */

/** A phone clock may run a little ahead of the server's. */
const CLOCK_SKEW_MS = 5 * 60_000;
/** The database's own distance rule for repair photos. */
const NEAR_METERS = 250;
const MAX_ACCURACY_ALLOWANCE = 200;

/**
 * When a photo was taken. A camera file says so itself. A live camera frame carries no such
 * record, so the shutter time counts; for a chosen file it would only say when it was chosen.
 */
export function takenTime(
  fromPhoto: string | undefined,
  live: boolean | undefined,
  capturedAt: string | undefined,
  now: number,
): string | undefined {
  if (fromPhoto) return fromPhoto;
  if (!live || !capturedAt) return undefined;
  const time = Date.parse(capturedAt);
  return Number.isFinite(time) && time <= now + CLOCK_SKEW_MS ? capturedAt : undefined;
}

/** Findings on an "after" photo that no written reason can overrule. New photos are needed. */
const NOT_PROOF: ReadonlySet<string> = new Set([
  "NOT_CHECKED",
  "TIME_MISSING",
  "TIME_IN_FUTURE",
  "TAKEN_BEFORE_COMPLAINT",
  "LOCATION_MISSING",
  "LOCATION_FAR",
  "REUSED_OTHER_CASE",
  "SAME_AS_OTHER_PHOTO",
  "SAME_AS_CITIZEN_PHOTO",
]);

export interface CheckedPhoto {
  kind: string;
  checked: boolean;
  findings: readonly { code: string }[];
}

/** Why these repair photos cannot complete a case. Empty when a person may decide. */
export function completionBlockers(photos: readonly CheckedPhoto[]): string[] {
  const codes = photos
    .filter((photo) => photo.kind === "after")
    .flatMap((photo) => (photo.checked ? photo.findings.map((f) => f.code) : ["NOT_CHECKED"]));
  return [...new Set(codes.filter((code) => NOT_PROOF.has(code)))];
}

export function farFromSpot(meters: number, accuracy = 0): boolean {
  return meters > NEAR_METERS + Math.min(accuracy, MAX_ACCURACY_ALLOWANCE);
}

export function frameSize(width: number, height: number, longest: number): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
