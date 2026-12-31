/**
 * Proactive jobs: pre-breach alerts, escalations, silent-citizen reminders and
 * webhook retries. Each database job acts once per trigger, so overlapping runs
 * from several instances or an external cron are safe.
 */
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { logEvent } from "@/lib/observability/logger";
import { deliverCitizenMessages } from "./citizen-delivery";

const DEFAULT_INTERVAL_SECONDS = 60;
const MIN_INTERVAL_SECONDS = 5;

/** Returns the number of new deadline alerts. */
export async function runCaseSweeps(): Promise<number> {
  const db = getSupabaseAdmin();
  const monitored = await db.rpc("monitor_deadlines");
  if (monitored.error) throw new Error("Deadline monitor failed");
  // Missed deadlines move cases up a level. A failure here must not stop the other jobs.
  for (const job of ["escalate_sweep", "followup_sweep"] as const) {
    const { error } = await db.rpc(job);
    if (error) logEvent("warn", `maintenance.${job}.failed`, { error: error.message });
  }
  return Number(monitored.data ?? 0);
}

/** `NIVARAN_SCHEDULER_SECONDS=0` turns the in-process timer off. */
export function schedulerIntervalMs(value: string | undefined): number | null {
  const seconds = value?.trim() ? Number(value) : DEFAULT_INTERVAL_SECONDS;
  if (!Number.isFinite(seconds)) return DEFAULT_INTERVAL_SECONDS * 1000;
  return seconds <= 0 ? null : Math.max(MIN_INTERVAL_SECONDS, seconds) * 1000;
}

const holder = globalThis as unknown as { __nivaranScheduler?: NodeJS.Timeout };

export function startScheduler(): void {
  const interval = schedulerIntervalMs(process.env.NIVARAN_SCHEDULER_SECONDS);
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!interval || !configured || holder.__nivaranScheduler) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const alerts = await runCaseSweeps();
      const { sweepOutboxRetries } = await import("./maintenance");
      await sweepOutboxRetries({ limit: 25, origin: null });
      await deliverCitizenMessages();
      if (alerts) logEvent("info", "scheduler.alerts", { alerts });
    } catch (error) {
      logEvent("warn", "scheduler.failed", { error: error instanceof Error ? error.message : "unknown" });
    } finally {
      running = false;
    }
  };
  holder.__nivaranScheduler = setInterval(() => void tick(), interval);
  holder.__nivaranScheduler.unref?.();
}
