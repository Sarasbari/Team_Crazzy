---
type: object
cluster: domain
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Backend/lib/webhooks/outbox.ts
description: Append-only action_logs, transactional notification_outbox, and webhook_deliveries records.
---

# Audit & Outbox

Transactional audit trail (`action_logs`), async dispatch queue (`notification_outbox`), and native receiver receipts (`webhook_deliveries`).

## Why this shape

- Outbox pattern ensures DB assignment commits even if webhook HTTP fails, recording `RETRYING`/`FAILED` status with exponential backoff (`ADR-07`).
- Unique `idempotency_key` on `action_logs` prevents duplicate mutations on retries.

## Shape

- `ActionLogRow`: `grievance_id`, `actor`, `action`, `arguments`, `result`, `idempotency_key` (replay scope enforced in `create_intake`, `reveal_identity`, `review_case`, and `assign_grievance_tx`).
- `NotificationOutboxRow`: `mock_webhook_id`, `status` (`PENDING | DELIVERED | RETRYING | FAILED`), `attempts`, `next_retry_at`, `audit_id`, `lease_id`.
- `WebhookDeliveryRow`: `outbox_id`, `mock_webhook_id`, `response_status`, `latency_ms`, `delivery_key` (deduplicates successful receiver deliveries).

Citations: `Backend/lib/db/types.ts:98`, `Backend/lib/db/types.ts:109`, `Backend/lib/db/types.ts:121`, `Backend/lib/webhooks/outbox.ts:107`, `Database/supabase/migrations/202612160002_reliability.sql:1`.

## Connected to

- **owned-by:** [grievance](grievance.md)
- **joins:** [department](department.md), [officer-assign-and-webhook](../../processes/officer-assign-and-webhook.md)
- **looks-like-but-is-not:** `sanitizeWebhookPayload` redacts `complaint_text` whenever `identity_hiding=true`; raw PII never leaves to webhooks.

## If you change this

- **Hits:** `assign_grievance_tx` SQL RPC, `Backend/lib/services/maintenance.ts`, [officer-routes](../api/officer-routes.md), [system-routes](../api/system-routes.md), [settings-modal](../ui/settings-modal.md)
- **Does not hit:** Citizen voice transcription

## Surfaces

| Surface | Role |
|---|---|
| `assign_grievance_tx` | Atomically inserts `action_logs` + `notification_outbox` |
| `outbox.ts` | Dispatches to `/api/v1/mock-webhook/[id]` and updates attempts |
| Settings Modal | Displays sanitized `webhook_deliveries` table |

## See

- Source: [outbox.ts](../../../../Backend/lib/webhooks/outbox.ts)
- RPC: [202612160002_reliability.sql](../../../../Database/supabase/migrations/202612160002_reliability.sql)
