/** The steps worth showing: photo uploads and other events that change nothing are left out. */
export interface TimelineEvent {
  action?: string;
  stage: string;
  at: string;
}

// These are news even when the stage stays the same or looks like an earlier one.
const NOTABLE: ReadonlySet<string> = new Set(["REWORK", "SEND_BACK", "ESCALATE"]);

export function timelineSteps(events: readonly TimelineEvent[]): TimelineEvent[] {
  return events.filter(
    (event, index) => NOTABLE.has(event.action ?? "") || event.stage !== events[index - 1]?.stage,
  );
}
