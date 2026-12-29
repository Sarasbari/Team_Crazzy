import {
  SENSITIVE_CATEGORY_IDS,
  type Priority,
  type WorkflowStage,
} from "@/lib/constants/enums";
import type { CategoryMasterRow } from "@/lib/db/types";

import { operationalPriority, type reportedImpact } from "./impact";

const SENSITIVE_SET = new Set<string>(SENSITIVE_CATEGORY_IDS);

export function isSensitiveCategoryId(categoryId: string | null | undefined): boolean {
  if (!categoryId) return false;
  return SENSITIVE_SET.has(categoryId);
}

export interface DeterministicPolicyDecision {
  category_id: string | null;
  category: string | null;
  subcategory: string | null;
  department_id: string | null;
  sla_days: number | null;
  priority: Priority;
  sensitive: boolean;
  identity_hiding: boolean;
  workflow_stage: WorkflowStage;
  auto_close_blocked: true;
  reasons: string[];
  rule_ids: string[];
  resolution_eligible: boolean;
}

/**
 * Pure deterministic policy gate (C001-C030 overrides LLM output).
 * AI auto-closure is ALWAYS blocked on live cases (ADR-09).
 */
export function evaluateDeterministicPolicy(params: {
  categoryRow: CategoryMasterRow | null;
  preScreenSensitive: boolean;
  preScreenSignals: string[];
  llmUrgencyCandidate: Priority;
  llmConfidence: number;
  categoryConflict?: boolean;
  vectorUnavailable?: boolean;
  injectionDetected?: boolean;
  hasHighConfidenceDuplicate?: boolean;
  impact?: ReturnType<typeof reportedImpact>;
  recurrence?: number;
  /** The active local rule for this category and taluka asks for review. */
  localReview?: boolean;
}): DeterministicPolicyDecision {
  const {
    categoryRow,
    preScreenSensitive,
    preScreenSignals,
    llmUrgencyCandidate,
    llmConfidence,
    hasHighConfidenceDuplicate = false,
  } = params;

  const reasons: string[] = [];
  if (params.injectionDetected) reasons.push("Instruction-like text requires officer review.");

  if (!categoryRow) {
    const sensitive = preScreenSensitive;
    if (sensitive) {
      reasons.push(
        `Pre-LLM safety screen triggered (${preScreenSignals.join(", ") || "safety rule"}); routing to mandatory human review.`
      );
    } else {
      reasons.push("Category could not be mapped to C001–C030; requires officer triage.");
    }
    return {
      rule_ids: ["MASTER_UNMAPPED", ...(sensitive ? ["PROTECTED"] : [])],
      resolution_eligible: false,
      category_id: null,
      category: null,
      subcategory: null,
      department_id: null,
      sla_days: null,
      priority: sensitive ? "CRITICAL" : llmUrgencyCandidate,
      sensitive,
      identity_hiding: sensitive,
      workflow_stage:
        sensitive || params.injectionDetected ? "REVIEW_PENDING" : "UNCLASSIFIED",
      auto_close_blocked: true,
      reasons,
    };
  }

  const sensitive =
    preScreenSensitive ||
    categoryRow.sensitive ||
    isSensitiveCategoryId(categoryRow.category_id);
  const identityHiding = sensitive || categoryRow.identity_hiding;

  if (sensitive) {
    reasons.push(
      `Sensitive policy enforced (${categoryRow.category_id}): identity masked, mandatory human review, auto-close blocked.`
    );
  }

  if (preScreenSensitive && !categoryRow.sensitive) {
    reasons.push(
      `Pre-LLM safety signals escalated non-sensitive category (${preScreenSignals.join(", ")}) to sensitive review.`
    );
  }

  if (categoryRow.category_id === "C028" || categoryRow.category_id === "C029")
    reasons.push("District coordination requires an officer decision.");
  if (params.vectorUnavailable)
    reasons.push("Similarity checks unavailable. Officer confirmation required.");
  if (params.categoryConflict) reasons.push("Citizen and model categories differ. Officer confirmation required.");
  const autoDisabled = categoryRow.auto_resolution_allowed === false;
  if (autoDisabled) reasons.push("Category policy disables automatic resolution.");
  if (params.localReview) reasons.push("Local rule requires officer review.");

  const needsReview =
    autoDisabled ||
    params.localReview ||
    params.categoryConflict ||
    identityHiding ||
    params.vectorUnavailable ||
    params.injectionDetected ||
    sensitive ||
    llmConfidence < 0.7 ||
    hasHighConfidenceDuplicate ||
    categoryRow.category_id === "C028" ||
    categoryRow.category_id === "C029";

  if (!sensitive && llmConfidence < 0.7) {
    reasons.push("Low classification certainty; queued for officer confirmation.");
  }
  if (!sensitive && hasHighConfidenceDuplicate) {
    reasons.push(
      "Potential incident duplicate detected; queued for officer link confirmation."
    );
  }

  if(identityHiding && !sensitive) reasons.push("Identity protection requires officer review.");
  const priority = operationalPriority(categoryRow.default_priority, llmUrgencyCandidate, params.impact ?? null, params.recurrence ?? 0);
  const eligible = !needsReview && categoryRow.auto_resolution_allowed === true;
  const rules = [
    "MASTER_" + categoryRow.category_id,
    params.categoryConflict && "CATEGORY_CONFLICT",
    identityHiding && "PROTECTED", llmConfidence < 0.7 && "CONFIDENCE_LT_070",
    params.vectorUnavailable && "NO_VECTORS", params.injectionDetected && "UNTRUSTED_INSTRUCTIONS",
    hasHighConfidenceDuplicate && "DUPLICATE_REVIEW",
    autoDisabled && "AUTO_RESOLUTION_DISABLED", params.localReview && "LOCAL_REVIEW",
    ["C028","C029"].includes(categoryRow.category_id) && "DISTRICT_COORDINATION",
    params.impact && params.impact.count >= 100 && "IMPACT_100",
    (params.recurrence ?? 0) >= 3 && "RECURRENCE_3",
    eligible ? "PROPOSAL_ELIGIBLE" : "AUTO_RESOLUTION_BLOCKED",
  ].filter((rule):rule is string=>typeof rule==="string");
  if (!needsReview)
    reasons.push("Category policy permits assignment. Closure requires human confirmation.");
  const workflowStage: WorkflowStage = needsReview ? "REVIEW_PENDING" : "AUTO_ASSIGNED";

  return {
    category_id: categoryRow.category_id,
    category: categoryRow.category,
    subcategory: categoryRow.subcategory,
    department_id: categoryRow.responsible_department_id,
    sla_days: categoryRow.sla_days,
    priority,
    rule_ids: rules,
    resolution_eligible: eligible,
    sensitive,
    identity_hiding: identityHiding,
    workflow_stage: workflowStage,
    auto_close_blocked: true,
    reasons,
  };
}
