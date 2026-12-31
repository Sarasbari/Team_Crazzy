import { PRIORITIES, type Priority } from "@/lib/constants/enums";

// Only count explicitly reported people or households, never duplicate tickets.
export function reportedImpact(text: string) {
  const normalized = text.normalize("NFKC").replace(/[०-९]/g, c=>String(c.charCodeAt(0)-2406));
  const match = normalized.match(/(?<![\d.,-])(\d{1,7})\s*(households?|families|homes?|people|residents?|घरां|घरे|घरों|घर|कुटुंब|परिवार|नागरिक|लोक|लोग|व्यक्ती)/iu);
  if (!match || !Number(match[1])) return null;
  const households = /house|famil|home|घर|कुटुंब|परिवार/iu.test(match[2]!);
  return {count:Number(match[1]), unit: households ? "households" : "people", source:"citizen_reported" as const};
}

export function operationalPriority(base:Priority, urgency:Priority, impact:ReturnType<typeof reportedImpact>, recurrence:number):Priority {
  const floor = Math.max(PRIORITIES.indexOf(base),PRIORITIES.indexOf(urgency));
  const boost = (impact && impact.count >= 100 ? 1 : 0) + (recurrence >= 3 ? 1 : 0);
  // A scale estimate or recurrence alone must never imply a verified emergency.
  return PRIORITIES[Math.max(floor, Math.min(2, floor + boost))]!;
}
