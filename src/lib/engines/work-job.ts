/** The field worker's job: which step it is on, what to tick off and how far the spot is. Pure rules. */

/** Action log entry that holds the worker's ticks. */
export const CHECKLIST_ACTION = "WORK_CHECKLIST";

export type JobStep = "go" | "before" | "fix" | "finish" | "done";

/** Stages where the worker has not started, or has to start again. */
const WAITING_TO_START = new Set(["ALLOCATED", "RETURNED", "BLOCKED"]);
const EARTH_RADIUS_METERS = 6_371_000;

export function jobSteps(photosNeeded: boolean): Exclude<JobStep, "done">[] {
  return photosNeeded ? ["go", "before", "fix", "finish"] : ["go", "fix", "finish"];
}

export function jobStep(stage: string, photosNeeded: boolean, photos: readonly string[]): JobStep {
  if (WAITING_TO_START.has(stage)) return "go";
  if (stage !== "STARTED") return "done";
  if (photosNeeded && !photos.includes("before")) return "before";
  if (photosNeeded && !photos.includes("after")) return "fix";
  return "finish";
}

export interface Checklist {
  /** When the instruction was given; a newer one starts a fresh checklist. */
  since: string;
  lines: string[];
}

/** `instructions` come newest first. */
export function instructionLines(
  instructions: readonly { action: string; note: string; at: string }[] | undefined,
): Checklist {
  const latest = instructions?.find((item) => item.action === "ALLOCATE");
  if (!latest) return { since: "", lines: [] };
  return { since: latest.at, lines: latest.note.split("\n").map((line) => line.trim()).filter(Boolean) };
}

export interface Point {
  latitude: number;
  longitude: number;
}

/** Straight-line distance in whole metres. */
export function metersBetween(from: Point, to: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const half = (a: number, b: number) => Math.sin(rad(b - a) / 2) ** 2;
  const h =
    half(from.latitude, to.latitude) +
    Math.cos(rad(from.latitude)) * Math.cos(rad(to.latitude)) * half(from.longitude, to.longitude);
  return Math.round(2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h)));
}
