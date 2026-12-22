import { z } from "zod";
import {
  OFFICER_QUEUE_FILTERS,
} from "@/lib/constants/enums";
import {
  departmentIdSchema,
  grievanceIdSchema,
  incidentLinkStatusSchema,
  mockWebhookIdSchema,
  officialStatusSchema,
  outboxStatusSchema,
  workflowStageSchema,
} from "@/lib/schemas/common";

export const officerQueueQuerySchema = z.object({
  filter: z.enum(OFFICER_QUEUE_FILTERS).default("needs_review"),
  taluka: z.string().trim().max(120).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  cursor: z.string().trim().max(512).optional(),
});

export type OfficerQueueQuery = z.infer<typeof officerQueueQuerySchema>;

export const assignGrievanceRequestSchema = z.object({
  department_id: departmentIdSchema,
  note: z.string().trim().max(1000).optional(),
});

export type AssignGrievanceRequest = z.infer<typeof assignGrievanceRequestSchema>;

export const assignGrievanceResponseSchema = z.object({
  grievance_id: grievanceIdSchema,
  department_id: departmentIdSchema,
  workflow_stage: workflowStageSchema,
  status: officialStatusSchema,
  audit_id: z.string().uuid(),
  outbox_id: z.string().uuid().nullable(),
  mock_webhook_id: mockWebhookIdSchema,
  webhook_status: outboxStatusSchema,
  deduplicated: z.boolean().optional(),
});

export type AssignGrievanceResponse = z.infer<typeof assignGrievanceResponseSchema>;

export const reviewGrievanceRequestSchema = z
  .object({
    action: z.enum([
      "reassign_department",
      "escalate",
      "request_info",
      "set_in_progress",
      "mark_resolved",
      "close",
    ]),
    department_id: departmentIdSchema.optional(),
    note: z.string().trim().min(3, "Officer review note must be at least 3 characters").max(1500),
    resolution_text: z.string().trim().max(2000).optional(),
    missing_fields: z.array(z.string().trim().min(1)).max(10).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.action === "reassign_department" && !val.department_id) {
      ctx.addIssue({
        code: "custom",
        path: ["department_id"],
        message: "department_id is required when action is reassign_department",
      });
    }
    if (
      (val.action === "mark_resolved" || val.action === "close") &&
      (!val.resolution_text || val.resolution_text.length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["resolution_text"],
        message: "resolution_text (min 5 chars) is required to resolve or close a grievance",
      });
    }
  });

export type ReviewGrievanceRequest = z.infer<typeof reviewGrievanceRequestSchema>;

export const unmaskGrievanceRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "Audit reason must be at least 5 characters")
    .max(500, "Audit reason must not exceed 500 characters"),
});

export type UnmaskGrievanceRequest = z.infer<typeof unmaskGrievanceRequestSchema>;

export const unmaskGrievanceResponseSchema = z.object({
  grievance_id: grievanceIdSchema,
  complaint_text: z.string(),
  audit_id: z.string().uuid(),
});

export type UnmaskGrievanceResponse = z.infer<typeof unmaskGrievanceResponseSchema>;

export const patchIncidentMemberRequestSchema = z.object({
  grievance_id: grievanceIdSchema,
  link_status: incidentLinkStatusSchema.refine(
    (s) => s === "CONFIRMED" || s === "REJECTED",
    "link_status must be CONFIRMED or REJECTED"
  ),
  note: z.string().trim().max(500).optional(),
});

export type PatchIncidentMemberRequest = z.infer<typeof patchIncidentMemberRequestSchema>;
