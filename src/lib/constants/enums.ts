export const OFFICIAL_STATUSES = [
  "Submitted",
  "In Progress",
  "Resolved",
  "Closed",
] as const;

export type OfficialStatus = (typeof OFFICIAL_STATUSES)[number];

export const WORKFLOW_STAGES = [
  "ANALYSIS_PENDING",
  "ANALYZING",
  "REVIEW_PENDING",
  "UNCLASSIFIED",
  "AUTO_ASSIGNED",
  "HUMAN_ASSIGNED",
  "FAILED_ANALYSIS",
  "DUPLICATE_CHECK_PENDING",
  "ACTION_PENDING",
] as const;

export type WorkflowStage = (typeof WORKFLOW_STAGES)[number];

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const DATA_ORIGINS = ["SYNTHETIC_DEMO", "LIVE"] as const;
export type DataOrigin = (typeof DATA_ORIGINS)[number];

export const INCIDENT_LINK_STATUSES = [
  "CANDIDATE",
  "CONFIRMED",
  "REJECTED",
] as const;
export type IncidentLinkStatus = (typeof INCIDENT_LINK_STATUSES)[number];

export const OUTBOX_STATUSES = [
  "PENDING",
  "DELIVERED",
  "RETRYING",
  "FAILED",
] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const SENSITIVE_CATEGORY_IDS = [
  "C010",
  "C017",
  "C018",
  "C026",
  "C030",
] as const;
export type SensitiveCategoryId = (typeof SENSITIVE_CATEGORY_IDS)[number];

export const SLA_RISK_BANDS = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "LIMITED_HISTORY",
] as const;
export type SlaRiskBand = (typeof SLA_RISK_BANDS)[number];

export const DETECTED_LANGUAGES = [
  "mr-IN",
  "hi-IN",
  "en-IN",
  "unknown",
] as const;
export type DetectedLanguage = (typeof DETECTED_LANGUAGES)[number];

export const AI_MODELS = {
  PRIMARY: "gemini-3.5-flash-lite",
  FALLBACK: "gemini-3.8-flash",
  EMBEDDING: "gemini-embedding-001",
  EMBEDDING_DIMS: 768,
  STT: "saaras:v4",
} as const;

export const OFFICER_QUEUE_FILTERS = [
  "needs_review",
  "sla_risk",
  "sensitive",
  "repeat",
  "all",
] as const;
export type OfficerQueueFilter = (typeof OFFICER_QUEUE_FILTERS)[number];

export const REDACTED_COMPLAINT_PLACEHOLDER =
  "[IDENTITY PROTECTED — REDACTED PENDING AUTHORISED UNMASK]";
