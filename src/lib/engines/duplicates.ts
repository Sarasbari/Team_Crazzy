import { getSupabaseAdmin } from "@/lib/db/supabase";
import { normalizeLocality, normalizeTaluka } from "@/lib/constants/nanded";

export interface DuplicateScoringCandidate {
  grievance_id: string;
  incident_id: string | null;
  score_total: number;
  score_s: number;
  score_g: number | null;
  score_t: number;
  band: "CANDIDATE" | "HIGH_CONFIDENCE";
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
}

export interface DuplicateEngineResult {
  candidates: DuplicateScoringCandidate[];
  recurrence_90d_count: number;
  incident_id: string | null;
  has_high_confidence_duplicate: boolean;
}

interface CandidateRpcRow {
  grievance_id: string;
  category_id: string;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  status: string;
  workflow_stage: string;
  sensitive: boolean;
  identity_hiding: boolean;
  data_origin: string;
  cosine_similarity: number;
  existing_incident_id: string | null;
}

export function computeLocalityScoreG(params: {
  targetTaluka: string | null;
  targetLocality: string | null;
  candidateTaluka: string | null;
  candidateLocality: string | null;
}): number | null {
  const tLoc = normalizeLocality(params.targetLocality);
  const tTal = normalizeTaluka(params.targetTaluka);
  const cLoc = normalizeLocality(params.candidateLocality);
  const cTal = normalizeTaluka(params.candidateTaluka);

  // If either side has no location metadata at all, omit G and renormalize S + T
  if ((!tLoc && !tTal) || (!cLoc && !cTal)) {
    return null;
  }

  if (tTal && cTal && tTal.toLowerCase() !== cTal.toLowerCase()) return 0;
  if (tLoc && cLoc && tLoc.toLowerCase() === cLoc.toLowerCase()) {
    return 1.0;
  }

  if (tTal && cTal && tTal.toLowerCase() === cTal.toLowerCase()) {
    return 0.5;
  }

  // If localities exist on both sides and taluka wasn't provided, differing localities without matching taluka -> 0.0
  return 0.0;
}

export function computeDuplicateScore(params: {
  cosineSimilarity: number;
  scoreG: number | null;
  daysDiff: number;
}): { scoreTotal: number; scoreS: number; scoreG: number | null; scoreT: number } {
  const scoreS = Math.max(0, Math.min(1, params.cosineSimilarity));
  const scoreT = params.daysDiff <= 14 ? Math.max(0, 1 - params.daysDiff / 14) : 0;

  let rawTotal: number;
  if (params.scoreG === null) {
    // Renormalize 0.60 S + 0.15 T -> 0.80 S + 0.20 T
    rawTotal = 0.8 * scoreS + 0.2 * scoreT;
  } else {
    rawTotal = 0.6 * scoreS + 0.25 * params.scoreG + 0.15 * scoreT;
  }

  return {
    scoreTotal: Number(rawTotal.toFixed(3)),
    scoreS: Number(scoreS.toFixed(3)),
    scoreG: params.scoreG === null ? null : Number(params.scoreG.toFixed(3)),
    scoreT: Number(scoreT.toFixed(3)),
  };
}

function daysBetweenIsoDates(dateA: string, dateB: string): number {
  const a = new Date(`${dateA.slice(0, 10)}T00:00:00.000Z`).getTime();
  const b = new Date(`${dateB.slice(0, 10)}T00:00:00.000Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.abs(a - b) / 86_400_000;
}

/**
 * Evaluates duplicate & recurrence links across 14d active / 90d recurrence windows.
 * Never deletes or merges complaints. Cross-taluka (G=0.0) is never auto-grouped.
 */
export async function evaluateAndLinkDuplicates(params: {
  grievanceId: string;
  categoryId: string | null;
  embedding: number[];
  normalizedTaluka: string | null;
  normalizedLocality: string | null;
  submissionDate: string;
  sensitive: boolean;
}): Promise<DuplicateEngineResult> {
  if (!params.categoryId) {
    return {
      candidates: [],
      recurrence_90d_count: 0,
      incident_id: null,
      has_high_confidence_duplicate: false,
    };
  }

  const supabase = getSupabaseAdmin();
  const vectorLiteral = `[${params.embedding.join(",")}]`;

  const { data, error } = await supabase.rpc("find_recent_category_candidates", {
    query_embedding: vectorLiteral,
    p_category_id: params.categoryId,
    p_exclude_grievance_id: params.grievanceId,
    p_reference_date: params.submissionDate.slice(0, 10),
    p_window_days: 14,
    p_limit: 50,
  });

  if (error) {
    throw new Error(`find_recent_category_candidates failed: ${error.message}`);
  }

  const rows = (data ?? []) as CandidateRpcRow[];

  // 90-day recurrence counter (scoped to same locality/taluka when known)
  const { data: recurrence90dCount, error: countError } = await supabase.rpc(
    "count_recurrences",
    {
      p_id: params.grievanceId,
      p_category: params.categoryId,
      p_date: params.submissionDate.slice(0, 10),
      p_taluka: params.normalizedTaluka,
      p_locality: params.normalizedLocality,
      p_sensitive: params.sensitive,
    }
  );
  if (countError) throw new Error("Recurrence count unavailable");
  const activeCandidates: DuplicateScoringCandidate[] = [];

  for (const row of rows) {
    const scoreG = computeLocalityScoreG({
      targetTaluka: params.normalizedTaluka,
      targetLocality: params.normalizedLocality,
      candidateTaluka: row.normalized_taluka,
      candidateLocality: row.normalized_locality,
    });

    if (row.identity_hiding && !params.sensitive) continue;
    const daysDiff = daysBetweenIsoDates(params.submissionDate, row.submission_date);
    if (daysDiff > 14) continue;

    // Cross-taluka mismatch (G === 0.0) is never auto-grouped (TESTING.md)
    if (scoreG === 0) continue;

    // Sensitive cases do not link to public non-sensitive cases, and non-sensitive never link to sensitive
    if (row.sensitive !== params.sensitive) continue;

    const scored = computeDuplicateScore({
      cosineSimilarity: row.cosine_similarity,
      scoreG,
      daysDiff,
    });

    if (scored.scoreTotal >= 0.7) {
      activeCandidates.push({
        grievance_id: row.grievance_id,
        incident_id: row.existing_incident_id,
        score_total: scored.scoreTotal,
        score_s: scored.scoreS,
        score_g: scored.scoreG,
        score_t: scored.scoreT,
        band: scored.scoreTotal >= 0.85 ? "HIGH_CONFIDENCE" : "CANDIDATE",
        normalized_taluka: row.normalized_taluka,
        normalized_locality: row.normalized_locality,
        submission_date: row.submission_date,
      });
    }
  }

  activeCandidates.sort((a, b) => b.score_total - a.score_total);

  let resolvedIncidentId: string | null = null;

  if (activeCandidates.length > 0) {
    const existingGroupId =
      activeCandidates.find((c) => c.incident_id !== null)?.incident_id ?? null;

    if (existingGroupId) {
      resolvedIncidentId = existingGroupId;
    } else {
      const topCandidate = activeCandidates[0]!;
      const { data: createdGroup, error: grpErr } = await supabase
        .from("incident_groups")
        .insert({
          category_id: params.categoryId,
          normalized_locality: params.normalizedLocality ?? topCandidate.normalized_locality,
          normalized_taluka: params.normalizedTaluka ?? topCandidate.normalized_taluka,
          case_count: 1 + activeCandidates.length,
          risk_band: activeCandidates.some((c) => c.band === "HIGH_CONFIDENCE")
            ? "HIGH"
            : "MEDIUM",
        })
        .select("incident_id")
        .single();

      if (grpErr || !createdGroup) {
        throw new Error(`Failed creating incident_group: ${grpErr?.message}`);
      }
      resolvedIncidentId = createdGroup.incident_id as string;

      // Link matching existing active candidate(s) into the new incident group too
      const seedMembers = activeCandidates.slice(0, 5).map((c) => ({
        incident_id: resolvedIncidentId!,
        grievance_id: c.grievance_id,
        score_total: c.score_total,
        score_s: c.score_s,
        score_g: c.score_g,
        score_t: c.score_t,
        link_status: "CANDIDATE" as const,
      }));

      await supabase
        .from("incident_members")
        .upsert(seedMembers, {
          onConflict: "incident_id,grievance_id",
          ignoreDuplicates: true,
        });
    }

    const best = activeCandidates[0]!;
    const { error: memberErr } = await supabase.from("incident_members").upsert(
      {
        incident_id: resolvedIncidentId,
        grievance_id: params.grievanceId,
        score_total: best.score_total,
        score_s: best.score_s,
        score_g: best.score_g,
        score_t: best.score_t,
        link_status: "CANDIDATE",
      },
      { onConflict: "incident_id,grievance_id", ignoreDuplicates: true }
    );
    if (memberErr) {
      throw new Error(`Failed linking incident_member: ${memberErr.message}`);
    }

    const { count } = await supabase
      .from("incident_members")
      .select("grievance_id", { count: "exact", head: true })
      .eq("incident_id", resolvedIncidentId)
      .neq("link_status", "REJECTED");

    await supabase
      .from("incident_groups")
      .update({
        case_count: count ?? activeCandidates.length + 1,
        last_seen: new Date().toISOString(),
      })
      .eq("incident_id", resolvedIncidentId);

    for (const c of activeCandidates) {
      if (!c.incident_id) c.incident_id = resolvedIncidentId;
    }
  }

  return {
    candidates: activeCandidates.slice(0, 5),
    recurrence_90d_count: recurrence90dCount,
    incident_id: resolvedIncidentId,
    has_high_confidence_duplicate: activeCandidates.some((c) => c.band === "HIGH_CONFIDENCE"),
  };
}
