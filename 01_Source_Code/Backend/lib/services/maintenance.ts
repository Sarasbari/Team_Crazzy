import { getSupabaseAdmin } from "@/lib/db/supabase";
import { dispatchOutboxItem } from "@/lib/webhooks/outbox";
import { logEvent } from "@/lib/observability/logger";
import type { GrievanceRow, NotificationOutboxRow } from "@/lib/db/types";

export interface ReapStuckAnalysesResult {
  reaped: number;
  grievance_ids: string[];
  cutoff: string;
}

/**
 * Transitions grievances stuck in `ANALYZING` (e.g. the serverless function was
 * killed mid-analysis) back to `FAILED_ANALYSIS` so officers can triage them and
 * `/analyze?retry=1` can run again.
 */
export async function reapStuckAnalyses(params?: {
  olderThanMinutes?: number;
  now?: Date;
}): Promise<ReapStuckAnalysesResult> {
  const olderThanMinutes = Math.max(1, params?.olderThanMinutes ?? 10);
  const now = params?.now ?? new Date();
  const cutoffMs = now.getTime() - olderThanMinutes * 60_000;
  const cutoff = new Date(cutoffMs).toISOString();

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("grievances")
    .select("grievance_id, workflow_stage, updated_at, sensitive, priority")
    .in("workflow_stage", ["ANALYZING", "ANALYSIS_PENDING"])
    .eq("data_origin", "LIVE");

  if (error) {
    throw new Error(`Failed loading ANALYZING rows: ${error.message}`);
  }

  const stuck = (
    (data ?? []) as Array<
      Pick<
        GrievanceRow,
        "grievance_id" | "workflow_stage" | "updated_at" | "sensitive" | "priority"
      >
    >
  ).filter((row) => {
    const updated = Date.parse(row.updated_at);
    return Number.isFinite(updated) && updated <= cutoffMs;
  });

  const reaped: string[] = [];
  for (const row of stuck) {
    const { error: updErr } = await supabase
      .from("grievances")
      .update({
        workflow_stage: "FAILED_ANALYSIS",
        identity_hiding: true,
        analysis_claim: null,
        officer_rationale:
          "Analysis timed out before completion. Complaint preserved for manual officer triage.",
      })
      .eq("grievance_id", row.grievance_id)
      .eq("workflow_stage", row.workflow_stage)
      .eq("updated_at", row.updated_at)
      .select("grievance_id")
      .single();

    if (updErr) {
      logEvent("warn", "maintenance.reap_stuck_analyses.update_failed", {
        grievance_id: row.grievance_id,
        error: updErr.message,
      });
      continue;
    }

    await supabase.from("action_logs").insert({
      grievance_id: row.grievance_id,
      actor: "MAINTENANCE",
      action: "STUCK_ANALYSIS_REAPED",
      arguments: { older_than_minutes: olderThanMinutes, cutoff },
      result: { workflow_stage: "FAILED_ANALYSIS" },
    });

    reaped.push(row.grievance_id);
  }

  if (reaped.length > 0) {
    logEvent("info", "maintenance.reap_stuck_analyses", {
      reaped: reaped.length,
      grievance_ids: reaped,
    });
  }

  return { reaped: reaped.length, grievance_ids: reaped, cutoff };
}

export interface OutboxSweepResult {
  attempted: number;
  delivered: number;
  retrying: number;
  failed: number;
  outbox_ids: string[];
}

/**
 * Retries `notification_outbox` rows that are due (`status='RETRYING'` and
 * `next_retry_at <= now`). `dispatchOutboxItem` owns attempt counting and caps
 * rows at three attempts before marking them `FAILED`.
 */
export async function sweepOutboxRetries(params?: {
  limit?: number;
  now?: Date;
  origin?: string | null;
}): Promise<OutboxSweepResult> {
  const limit = Math.min(100, Math.max(1, params?.limit ?? 25));
  const nowMs = (params?.now ?? new Date()).getTime();

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("notification_outbox")
    .select("*")
    .in("status", ["PENDING", "RETRYING"])
    .order("next_retry_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(`Failed loading RETRYING outbox rows: ${error.message}`);
  }

  const due = ((data ?? []) as NotificationOutboxRow[])
    .filter((row) => {
      const retryAt = Date.parse(row.next_retry_at);
      return !Number.isFinite(retryAt) || retryAt <= nowMs;
    })
    .slice(0, limit);

  const result: OutboxSweepResult = {
    attempted: 0,
    delivered: 0,
    retrying: 0,
    failed: 0,
    outbox_ids: [],
  };

  for (const row of due) {
    result.attempted += 1;
    result.outbox_ids.push(row.id);
    try {
      const dispatch = await dispatchOutboxItem({
        outboxId: row.id,
        origin: params?.origin ?? null,
      });
      if (dispatch.outbox_status === "DELIVERED") result.delivered += 1;
      else if (dispatch.outbox_status === "FAILED") result.failed += 1;
      else result.retrying += 1;
    } catch (err) {
      result.failed += 1;
      logEvent("warn", "maintenance.sweep_outbox.dispatch_failed", {
        outbox_id: row.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (result.attempted > 0) {
    logEvent("info", "maintenance.sweep_outbox", {
      attempted: result.attempted,
      delivered: result.delivered,
      retrying: result.retrying,
      failed: result.failed,
    });
  }

  return result;
}
