---
type: process
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
consumes: [../objects/api/officer-routes.md, ../objects/domain/grievance.md, ../objects/domain/department.md]
produces: [../objects/domain/audit-outbox.md]
description: Idempotent officer assignment transaction, outbox creation, and mock webhook delivery.
---

# officer-assign-and-webhook

Officer approves or reassigns a grievance, atomically committing DB state, audit log, and outbox row before dispatching the native mock webhook.

## Input → Movement → Output

An authenticated officer request (`grievance_id`, `department_id`, `x-idempotency-key`) enters `/assign` or `/review`. Postgres `assign_grievance_tx` atomically updates `grievances`, inserts `action_logs` (deduplicating on `idempotency_key`), and enqueues `notification_outbox`. Post-commit `dispatchOutboxItem` delivers a PII-sanitized payload to `POST /api/v1/mock-webhook/[mock_webhook_id]`.

## Why this shape

- First delivery is due immediately when a pending row has zero attempts and identical creation and retry timestamps. Later attempts respect the scheduled retry or lease time.
- Transactional outbox ensures an offline or failing webhook never rolls back the official department assignment (`RETRYING` backoff instead).

## Steps

1. Verify `requireOfficerAuth` + `x-idempotency-key` (`Frontend/app/api/v1/grievances/%5Bid%5D/assign/route.ts:17`).
2. Execute `supabase.rpc("assign_grievance_tx", ...)` (`Database/supabase/migrations/202612160002_reliability.sql:5`).
3. If `outbox_id` is new (`!deduplicated`), call `dispatchOutboxItem` with `lease_id` lock (`Backend/lib/webhooks/outbox.ts:107`).
4. Receiver `POST /api/v1/mock-webhook/[id]` validates `x-outbox-lease`, sanitizes payload, and inserts `webhook_deliveries` deduplicated by `delivery_key` (`Backend/lib/webhooks/outbox.ts:37`).
5. Update `notification_outbox.status` to `DELIVERED`, `RETRYING`, or `FAILED` (`Backend/lib/webhooks/outbox.ts:204`).

## If you change this

- **Hits:** [audit-outbox](../objects/domain/audit-outbox.md), [officer-routes](../objects/api/officer-routes.md), [system-routes](../objects/api/system-routes.md), `Other_Files/tests/verify-m4.test.ts` (`M4-3`)
- **Does not hit:** Gemini Call 1 / Call 2 or pgvector embeddings

## Surfaces

| Surface | Role |
|---|---|
| Officer Console | Executes `Approve & Assign` and `Reassign Department` |
| Settings Modal | Displays recorded rows in `Webhook Delivery Log` |

## See

- Objects: [audit-outbox](../objects/domain/audit-outbox.md), [officer-routes](../objects/api/officer-routes.md)
- Source: [outbox.ts](../../../Backend/lib/webhooks/outbox.ts)
