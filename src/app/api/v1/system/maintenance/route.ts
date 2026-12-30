import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isVerifiedStaff } from "@/lib/auth/officer";
import { jsonError } from "@/lib/http/responses";
import { reapStuckAnalyses, sweepOutboxRetries } from "@/lib/services/maintenance";
import { logEvent } from "@/lib/observability/logger";

import {getSupabaseAdmin} from "@/lib/db/supabase";

const maintenanceRequestSchema = z.object({
  reap_stuck_analyses: z.boolean().default(true),
  sweep_outbox: z.boolean().default(true),
  stuck_analysis_minutes: z.coerce.number().int().min(1).max(1440).default(10),
  outbox_limit: z.coerce.number().int().min(1).max(100).default(25),
});

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

function hasValidCronSecret(request: Request): boolean {
  const expected = process.env.MAINTENANCE_CRON_SECRET?.trim();
  if (!expected) return false;

  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization")?.trim() ?? "");
  const candidate = match?.[1]?.trim();
  if (!candidate) return false;

  return crypto.timingSafeEqual(sha256(candidate), sha256(expected));
}

async function authorizeMaintenance(request: Request): Promise<NextResponse | null> {
  if (
    request.method === "GET"
      ? hasValidCronSecret(request)
      : await isVerifiedStaff(request)
  )
    return null;

  return jsonError(
    "Unauthorized: staff session or maintenance cron secret required.",
    401,
    "MAINTENANCE_UNAUTHORIZED"
  );
}

async function runMaintenance(request: Request, rawBody: unknown): Promise<NextResponse> {
  const parsed = maintenanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const options = parsed.data;
  let origin: string | null = null;
  try {
    origin = new URL(request.url).origin;
  } catch {
    origin = null;
  }

  try {
    const monitored = request.method==="GET" ? await getSupabaseAdmin().rpc("monitor_deadlines") : null;
    if(monitored?.error) throw new Error("Deadline monitor failed");
    // Missed deadlines move cases up a level. A failure here must not stop the other jobs.
    if (request.method === "GET") {
      const swept = await getSupabaseAdmin().rpc("escalate_sweep");
      if (swept.error) logEvent("warn", "maintenance.escalation_sweep.failed", { error: swept.error.message });
      const reminded = await getSupabaseAdmin().rpc("followup_sweep");
      if (reminded.error) logEvent("warn", "maintenance.followup_sweep.failed", { error: reminded.error.message });
    }
    const reaped = options.reap_stuck_analyses
      ? await reapStuckAnalyses({
          olderThanMinutes: options.stuck_analysis_minutes,
        })
      : null;
    const outbox = options.sweep_outbox
      ? await sweepOutboxRetries({ limit: options.outbox_limit, origin })
      : null;

    return NextResponse.json(
      {
        alerts: monitored?.data ?? null,
        ran_at: new Date().toISOString(),
        reap_stuck_analyses: reaped,
        sweep_outbox: outbox,
      },
      { status: 200 }
    );
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Maintenance run failed",
      500,
      "MAINTENANCE_FAILED"
    );
  }
}

/** Cron-friendly entry point (Vercel Cron sends GET with a Bearer secret). */
export async function GET(request: Request) {
  const authError = await authorizeMaintenance(request);
  if (authError) return authError;
  return runMaintenance(request, {});
}

/** Officer-triggered maintenance with optional tuning knobs. */
export async function POST(request: Request) {
  const authError = await authorizeMaintenance(request);
  if (authError) return authError;

  let rawBody: unknown = {};
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > 0) {
    try {
      rawBody = await request.json();
    } catch {
      return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
    }
  }

  return runMaintenance(request, rawBody);
}
