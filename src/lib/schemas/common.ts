import { z } from "zod";
import {
  DATA_ORIGINS,
  DETECTED_LANGUAGES,
  INCIDENT_LINK_STATUSES,
  OFFICIAL_STATUSES,
  OUTBOX_STATUSES,
  PRIORITIES,
  SLA_RISK_BANDS,
  WORKFLOW_STAGES,
} from "@/lib/constants/enums";

export const grievanceIdSchema = z
  .string()
  .trim()
  .regex(/^GRV-\d{5,}$/, "Expected grievance ID like GRV-00801");

export const incidentIdSchema = z
  .string()
  .trim()
  .regex(/^INC-\d{5,}$/, "Expected incident ID like INC-00001");

export const categoryIdSchema = z
  .string()
  .trim()
  .regex(/^C(00[1-9]|0[12]\d|030)$/, "Expected category ID C001–C030");

export const departmentIdSchema = z
  .string()
  .trim()
  .regex(/^D(00[1-9]|01\d|020)$/, "Expected department ID D001–D020");

export const mockWebhookIdSchema = z
  .string()
  .trim()
  .regex(
    /^MOCK-WEBHOOK-D(00[1-9]|01\d|020)$/,
    "Expected MOCK-WEBHOOK-D001..D020"
  );

export const officialStatusSchema = z.enum(OFFICIAL_STATUSES);
export const workflowStageSchema = z.enum(WORKFLOW_STAGES);
export const prioritySchema = z.enum(PRIORITIES);
export const dataOriginSchema = z.enum(DATA_ORIGINS);
export const incidentLinkStatusSchema = z.enum(INCIDENT_LINK_STATUSES);
export const outboxStatusSchema = z.enum(OUTBOX_STATUSES);
export const detectedLanguageSchema = z.enum(DETECTED_LANGUAGES);
export const slaRiskBandSchema = z.enum(SLA_RISK_BANDS);

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency key must be at least 8 characters")
  .max(128, "Idempotency key must be at most 128 characters");
