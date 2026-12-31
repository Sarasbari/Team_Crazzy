import { z } from "zod";
import {
  categoryIdSchema,
  dataOriginSchema,
  departmentIdSchema,
  detectedLanguageSchema,
  grievanceIdSchema,
  incidentIdSchema,
  officialStatusSchema,
  prioritySchema,
  slaRiskBandSchema,
  workflowStageSchema,
} from "@/lib/schemas/common";

export const createGrievanceRequestSchema = z.object({
  complaint_text: z
    .string()
    .trim()
    .min(5, "Complaint text must be at least 5 characters")
    .max(5000, "Complaint text must not exceed 5000 characters"),
  language: detectedLanguageSchema.optional(),
  broad_location_taluka: z.string().trim().max(120).optional().nullable(),
  broad_location_locality: z.string().trim().max(120).optional().nullable(),
});

export type CreateGrievanceRequest = z.infer<typeof createGrievanceRequestSchema>;

export const createGrievanceResponseSchema = z.object({
  grievance_id: grievanceIdSchema,
  status: z.literal("Submitted"),
  workflow_stage: z.literal("ANALYSIS_PENDING"),
  normalized_taluka: z.string().nullable(),
  normalized_locality: z.string().nullable(),
});

export type CreateGrievanceResponse = z.infer<typeof createGrievanceResponseSchema>;

export const patchGrievanceRequestSchema = z
  .object({
    complaint_text: z.string().trim().min(5).max(5000).optional(),
    summary_en: z.string().trim().min(3).max(2000).optional(),
    broad_location_taluka: z.string().trim().max(120).optional().nullable(),
    broad_location_locality: z.string().trim().max(120).optional().nullable(),
    additional_details: z.string().trim().max(2000).optional(),
  })
  .refine(
    (val) => Object.values(val).some((v) => v !== undefined),
    "At least one field must be provided for update"
  );

export type PatchGrievanceRequest = z.infer<typeof patchGrievanceRequestSchema>;

/**
 * Gemini Call 1 — Structured Extract & Triage (AI_AGENT_SPEC.md §2)
 */
export const geminiCall1OutputSchema = z.strictObject({
  summary_en: z.string().trim().min(1).max(2000),
  language: detectedLanguageSchema,
  category_id: z.union([categoryIdSchema, z.literal("UNCLASSIFIED")]),
  locality_extracted: z.string().trim().max(120).nullable(),
  taluka_extracted: z.string().trim().max(120).nullable(),
  urgency_candidate: prioritySchema,
  missing_fields: z.array(z.string().trim().max(160)).max(12),
  sensitive_signals: z.array(z.string().trim().max(160)).max(12),
  confidence: z.number().min(0).max(1),
  sentiment: z.enum(["CALM","FRUSTRATED","DISTRESSED","NEUTRAL","UNKNOWN"]).optional(),
  information_request: z.boolean().optional(),
});

export type GeminiCall1Output = z.infer<typeof geminiCall1OutputSchema>;

/**
 * Gemini Call 2 — Grounded Officer Rationale & Native Citizen Ack (AI_AGENT_SPEC.md §6)
 */
export const geminiCall2OutputSchema = z.strictObject({
  officer_rationale: z.string().trim().min(1).max(1500),
  citizen_ack: z.string().trim().min(1).max(1000),
});

export type GeminiCall2Output = z.infer<typeof geminiCall2OutputSchema>;

export const similarCaseDtoSchema = z.object({
  grievance_id: grievanceIdSchema,
  data_origin: dataOriginSchema,
  status: officialStatusSchema,
  similarity: z.number().min(0).max(1),
  category_id: categoryIdSchema.nullable(),
  normalized_taluka: z.string().nullable(),
  normalized_locality: z.string().nullable(),
  submission_date: z.string(),
  summary_en: z.string().nullable(),
});

export type SimilarCaseDto = z.infer<typeof similarCaseDtoSchema>;

export const duplicateCandidateDtoSchema = z.object({
  grievance_id: grievanceIdSchema,
  incident_id: incidentIdSchema.nullable(),
  score_total: z.number().min(0).max(1),
  score_s: z.number().min(0).max(1),
  score_g: z.number().min(0).max(1).nullable(),
  score_t: z.number().min(0).max(1),
  band: z.enum(["CANDIDATE", "HIGH_CONFIDENCE"]),
  normalized_taluka: z.string().nullable(),
  normalized_locality: z.string().nullable(),
  submission_date: z.string(),
});

export type DuplicateCandidateDto = z.infer<typeof duplicateCandidateDtoSchema>;

export const slaAssessmentDtoSchema = z.object({
  risk_band: slaRiskBandSchema,
  sla_days: z.number().int().nullable(),
  open_backlog: z.number().int().min(0),
  resolved_sample_size: z.number().int().min(0),
  breach_count: z.number().int().min(0),
  p50_resolution_days: z.number().min(0),
  p75_resolution_days: z.number().min(0),
  grounded_reasons: z.array(z.string()),
});

export type SlaAssessmentDto = z.infer<typeof slaAssessmentDtoSchema>;

export const analyzeGrievanceResponseSchema = z.object({
  grievance_id: grievanceIdSchema,
  status: officialStatusSchema,
  workflow_stage: workflowStageSchema,
  category_id: categoryIdSchema.nullable(),
  category: z.string().nullable(),
  subcategory: z.string().nullable(),
  department_id: departmentIdSchema.nullable(),
  department_name: z.string().nullable(),
  priority: prioritySchema.nullable(),
  sla_days: z.number().int().nullable(),
  sensitive: z.boolean(),
  identity_hiding: z.boolean(),
  language: detectedLanguageSchema.nullable(),
  summary_en: z.string().nullable(),
  citizen_ack: z.string().nullable(),
  officer_rationale: z.string().nullable(),
  missing_fields: z.array(z.string()),
  normalized_taluka: z.string().nullable(),
  normalized_locality: z.string().nullable(),
  similar_cases: z.array(similarCaseDtoSchema),
  duplicate_candidates: z.array(duplicateCandidateDtoSchema),
  recurrence_90d_count: z.number().int().min(0),
  sla_assessment: slaAssessmentDtoSchema.nullable(),
  trace_id: z.string().nullable(),
  incident_id: incidentIdSchema.nullable(),
});

export type AnalyzeGrievanceResponse = z.infer<typeof analyzeGrievanceResponseSchema>;

export const citizenTrackResponseSchema = z.object({
  grievance_id: grievanceIdSchema,
  status: officialStatusSchema,
  workflow_stage: workflowStageSchema,
  category_id: categoryIdSchema.nullable(),
  category: z.string().nullable(),
  subcategory: z.string().nullable(),
  department_id: departmentIdSchema.nullable(),
  department_name: z.string().nullable(),
  broad_location_taluka: z.string().nullable(),
  broad_location_locality: z.string().nullable(),
  normalized_taluka: z.string().nullable(),
  normalized_locality: z.string().nullable(),
  submission_date: z.string(),
  resolution_date: z.string().nullable(),
  priority: prioritySchema.nullable(),
  sla_days: z.number().int().nullable(),
  due_at: z.string().nullable(),
  sensitive: z.boolean(),
  identity_hiding: z.boolean(),
  language: z.string().nullable(),
  summary_en: z.string().nullable(),
  complaint_text: z.string(),
  citizen_ack: z.string().nullable(),
  missing_fields: z.array(z.string()),
  data_origin: dataOriginSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

export type CitizenTrackResponse = z.infer<typeof citizenTrackResponseSchema>;
