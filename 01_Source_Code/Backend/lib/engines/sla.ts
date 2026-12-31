import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { SlaRiskBand } from "@/lib/constants/enums";
import type { SlaAssessmentDto } from "@/lib/schemas";

interface DeptSlaStatsRow {
  department_id: string;
  open_backlog: number;
  resolved_count: number;
  breach_count: number;
  p50_resolution_days: number;
  p75_resolution_days: number;
}

export function evaluateSlaBandFromStats(
  stats: DeptSlaStatsRow,
  slaDays: number | null
): SlaAssessmentDto {
  const n = stats.resolved_count;
  const p50 = Number(stats.p50_resolution_days.toFixed(1));
  const p75 = Number(stats.p75_resolution_days.toFixed(1));

  if (n < 10) {
    return {
      risk_band: "LIMITED_HISTORY",
      sla_days: slaDays,
      open_backlog: stats.open_backlog,
      resolved_sample_size: n,
      breach_count: stats.breach_count,
      p50_resolution_days: p50,
      p75_resolution_days: p75,
      grounded_reasons: [
        `LIMITED HISTORY · Only ${n} resolved cases in ${stats.department_id} (minimum 10 required for reliable SLA band)`,
        `Open backlog: ${stats.open_backlog} active cases`,
      ],
    };
  }

  const breachRatePct = ((stats.breach_count / n) * 100).toFixed(1);
  const breachRatio = stats.breach_count / n;
  const elevatedBacklog = stats.open_backlog >= 20;

  let riskBand: SlaRiskBand = "LOW";
  if ((slaDays !== null && slaDays < p75) || elevatedBacklog || breachRatio >= 0.6) {
    riskBand = "HIGH";
  } else if (
    (slaDays !== null && slaDays < p50) ||
    stats.open_backlog >= 10 ||
    breachRatio >= 0.35
  ) {
    riskBand = "MEDIUM";
  }

  const reasons: string[] = [];
  if (slaDays !== null) {
    reasons.push(
      `${riskBand} SLA RISK · Dept p75 takes ${p75}d (median ${p50}d) vs ${slaDays}d SLA`
    );
  } else {
    reasons.push(`${riskBand} SLA RISK · Dept p75 takes ${p75}d (median ${p50}d)`);
  }
  reasons.push(`Breach rate ${breachRatePct}% (${stats.breach_count}/${n} resolved)`);
  reasons.push(`Backlog: ${stats.open_backlog}`);

  return {
    risk_band: riskBand,
    sla_days: slaDays,
    open_backlog: stats.open_backlog,
    resolved_sample_size: n,
    breach_count: stats.breach_count,
    p50_resolution_days: p50,
    p75_resolution_days: p75,
    grounded_reasons: reasons,
  };
}

export async function computeDepartmentSlaRisk(
  departmentId: string | null,
  slaDays: number | null
): Promise<SlaAssessmentDto | null> {
  if (!departmentId) return null;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc("compute_department_sla_stats", {
    p_department_id: departmentId,
  });

  if (error) {
    throw new Error(`compute_department_sla_stats failed: ${error.message}`);
  }

  const row = (Array.isArray(data) ? data[0] : data) as DeptSlaStatsRow | undefined;
  if (!row) return null;

  return evaluateSlaBandFromStats(row, slaDays);
}
