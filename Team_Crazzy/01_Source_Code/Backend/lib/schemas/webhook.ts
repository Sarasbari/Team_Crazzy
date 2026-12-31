import { z } from "zod";
import { grievanceIdSchema, mockWebhookIdSchema } from "@/lib/schemas/common";

export const mockWebhookPayloadSchema = z
  .object({
    event_type: z.string().trim().min(1),
    grievance_id: grievanceIdSchema,
    department_id: z.string().trim().min(1).optional(),
    mock_webhook_id: mockWebhookIdSchema.optional(),
    outbox_id: z.string().uuid().optional(),
    simulate_failure: z.boolean().optional(),
  })
  .passthrough();

export type MockWebhookPayload = z.infer<typeof mockWebhookPayloadSchema>;

export const webhookDeliveriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export type WebhookDeliveriesQuery = z.infer<typeof webhookDeliveriesQuerySchema>;
