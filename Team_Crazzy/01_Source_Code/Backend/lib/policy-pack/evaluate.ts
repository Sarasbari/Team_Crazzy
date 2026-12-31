/**
 * The single policy decision for a case under one snapshot.
 * Covers the organizer rules only. The original safeguards in
 * `engines/policy.ts` still apply on top and may add review, never remove it.
 */
import {
  localRuleKey,
  type EvidenceMode,
  type PolicyField,
  type PolicySnapshot,
} from "./parse";

export interface PolicyCaseInput {
  categoryId: string;
  taluka: string;
  /** Original submission date, YYYY-MM-DD. */
  submittedOn: string;
  answers: Readonly<Record<string, unknown>>;
}

export type ReviewReason = "SENSITIVE" | "IDENTITY_HIDING" | "AUTO_RESOLUTION_DISABLED" | "LOCAL_RULE";

export interface PolicyDecision {
  categoryId: string;
  departmentId: string;
  departmentName: string;
  mockWebhookId: string;
  assignee: string;
  slaDays: number;
  dueOn: string;
  protected: boolean;
  reviewRequired: boolean;
  reviewReasons: ReviewReason[];
  missingFields: string[];
  invalidFields: string[];
  evidenceMode: EvidenceMode | null;
  escalationHours: [supervisor: number, senior: number];
}

export function addCalendarDays(date: string, days: number): string {
  const start = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== date)
    throw new Error(`Invalid submission date: ${date}`);
  start.setUTCDate(start.getUTCDate() + days);
  return start.toISOString().slice(0, 10);
}

export function isValidAnswer(field: PolicyField, value: unknown): boolean {
  switch (field.type) {
    case "text":
      return typeof value === "string" && value.trim() !== "";
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return Number.isInteger(value) && (value as number) >= field.min && (value as number) <= field.max;
    case "enum":
      return typeof value === "string" && field.choices.includes(value);
  }
}

export function evaluatePolicyCase(snapshot: PolicySnapshot, input: PolicyCaseInput): PolicyDecision {
  const category = snapshot.categories.get(input.categoryId);
  if (!category) throw new Error(`Unknown category ${input.categoryId} in V${snapshot.version}`);

  const local = snapshot.localRules.get(localRuleKey(category.id, input.taluka));
  const departmentId = local?.departmentId ?? category.departmentId;
  const department = snapshot.departments.get(departmentId)!;
  const slaDays = local?.slaDays ?? category.slaDays;

  const reviewReasons: ReviewReason[] = [];
  if (category.sensitive) reviewReasons.push("SENSITIVE");
  if (category.identityHiding) reviewReasons.push("IDENTITY_HIDING");
  if (!category.autoResolutionAllowed) reviewReasons.push("AUTO_RESOLUTION_DISABLED");
  if (local?.requireReview) reviewReasons.push("LOCAL_RULE");

  const missingFields: string[] = [];
  const invalidFields: string[] = [];
  for (const id of category.requiredFields) {
    if (!Object.hasOwn(input.answers, id)) missingFields.push(id);
    else if (!isValidAnswer(snapshot.fields.get(id)!, input.answers[id])) invalidFields.push(id);
  }

  return {
    categoryId: category.id,
    departmentId,
    departmentName: department.name,
    mockWebhookId: department.mockWebhookId,
    assignee:
      departmentId === category.departmentId ? category.assignee : `${department.name} - Duty Officer (Demo)`,
    slaDays,
    dueOn: addCalendarDays(input.submittedOn, slaDays),
    protected: category.sensitive || category.identityHiding,
    reviewRequired: reviewReasons.length > 0,
    reviewReasons,
    missingFields,
    invalidFields,
    evidenceMode: category.evidenceMode,
    escalationHours: category.escalationHours,
  };
}
