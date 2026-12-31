import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";

/**
 * Durable async analysis jobs + strictly scoped exact-hash category cache (Task 6).
 *
 * Safety invariants:
 * - Sensitive or prompt-injection inputs NEVER touch the shared decision cache.
 * - Cache stores ONLY `category_id` + `confidence` scoped by jurisdiction, language,
 *   model, policy version, prompt version and normalized text.
 * - Never reuses another report's summary, identity, evidence or routing decision.
 * - Policy engine MUST still run deterministically on every cache hit.
 */

export const ANALYSIS_VERSION = "v2" as const;
export const POLICY_VERSION = "C001-C030:2026-12" as const;
export const PROMPT_VERSION = "call1-v2" as const;

export function normalizeTextForCache(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

export function buildDecisionCacheKey(params: {
  jurisdiction: string;
  language: string;
  model: string;
  policyVersion?: string;
  promptVersion?: string;
  complaintText: string;
}): string | null {
  const preScreen = runPreLlmSafetyScreen(params.complaintText);
  if (preScreen.pre_screen_sensitive || preScreen.prompt_injection_detected) {
    return null;
  }
  const normalized = normalizeTextForCache(params.complaintText);
  if (normalized.length < 12) return null;
  const raw = [
    params.jurisdiction.toLowerCase().trim(),
    params.language.toLowerCase().trim(),
    params.model.trim(),
    params.policyVersion ?? POLICY_VERSION,
    params.promptVersion ?? PROMPT_VERSION,
    normalized,
  ].join("|");
  return createHash("sha256").update(raw).digest("hex");
}

export async function lookupExactDecisionCache(
  supabase: SupabaseClient,
  params: {
    jurisdiction: string;
    language: string;
    model: string;
    complaintText: string;
  }
): Promise<{ category_id: string; confidence: number; cache_key: string } | null> {
  const key = buildDecisionCacheKey(params);
  if (!key) return null;

  const { data, error } = await supabase
    .from("ai_decision_cache")
    .select("category_id, confidence, expires_at")
    .eq("cache_key", key)
    .maybeSingle();
  if (error || !data) return null;
  if (new Date(String(data.expires_at)).getTime() <= Date.now()) return null;

  return {
    category_id: String(data.category_id),
    confidence: Number(data.confidence),
    cache_key: key,
  };
}

export async function enqueueAnalysisJob(
  supabase: SupabaseClient,
  params: {
    grievanceId: string;
    inputRevision?: number;
    analysisVersion?: string;
  }
): Promise<{ job_id: string; status: string; deduplicated: boolean }> {
  const rev = params.inputRevision ?? 1;
  const version = params.analysisVersion ?? ANALYSIS_VERSION;
  const idempotencyKey = `analyze:${params.grievanceId}:${rev}:${version}`;

  const { data: existing } = await supabase
    .from("analysis_jobs")
    .select("id, status")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    return { job_id: String(existing.id), status: String(existing.status), deduplicated: true };
  }

  const { data, error } = await supabase
    .from("analysis_jobs")
    .insert({
      grievance_id: params.grievanceId,
      input_revision: rev,
      analysis_version: version,
      status: "QUEUED",
      idempotency_key: idempotencyKey,
    })
    .select("id, status")
    .single();

  if (error) throw new Error(`Failed enqueueing analysis job: ${error.message}`);
  return { job_id: String(data.id), status: String(data.status), deduplicated: false };
}

export function isAsyncAnalyzeEnabled(): boolean {
  return process.env.NIVARAN_ASYNC_ANALYZE === "true";
}
