---
type: process
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
consumes: [../objects/api/officer-routes.md, ../objects/domain/grievance.md, ../objects/domain/department.md]
produces: [../objects/domain/audit-outbox.md]
description: Idempotent officer assignment transaction, outbox creation, and mock webhook delivery.
---

# officer-assign-and-webhook

Officer approves or reassigns a grievance, atomically committing DB state, audit log, and outbox row before dispatching the native mock webhook.

## Input → Movement → Output

An authenticated officer request (`grievance_id`, `department_id`, `x-idempotency-key`) enters `/assign` or `/review`. Postgres `assign_grievance_tx` atomically updates `grievances`, inserts `action_logs` (deduplicating on `idempotency_key`), and enqueues `notification_outbox`. Post-commit `dispatchOutboxItem` delivers a PII-sanitized payload to `POST /api/v1/mock-webhook/[mock_webhook_id]`.

## Why this shape

- Transactional outbox ensures an offline or failing webhook never rolls back the official department assignment (`RETRYING` backoff instead).

## Steps

1. Verify `requireOfficerAuth` + `x-idempotency-key` (`src/app/api/v1/grievances/%5Bid%5D/assign/route.ts:19`).
2. Execute `supabase.rpc("assign_grievance_tx", ...)` (`supabase/migrations/202612150002_rpc_and_functions.sql:171`).
3. If `outbox_id` is new (`!deduplicated`), call `dispatchOutboxItem` (`src/lib/webhooks/outbox.ts:90`).
4. Receiver `POST /api/v1/mock-webhook/[id]` sanitizes payload and inserts `webhook_deliveries` (`src/lib/webhooks/outbox.ts:29`).
5. Update `notification_outbox.status` to `DELIVERED`, `RETRYING`, or `FAILED` (`src/lib/webhooks/outbox.ts:153`).

## If you change this

- **Hits:** [audit-outbox](../objects/domain/audit-outbox.md), [officer-routes](../objects/api/officer-routes.md), [system-routes](../objects/api/system-routes.md), `tests/verify-m4.test.ts` (`M4-3`)
- **Does not hit:** Gemini Call 1 / Call 2 or pgvector embeddings

## Surfaces

| Surface | Role |
|---|---|
| Officer Console | Executes `Approve & Assign` and `Reassign Department` |
| Settings Modal | Displays recorded rows in `Webhook Delivery Log` |

## See

- Objects: [audit-outbox](../objects/domain/audit-outbox.md), [officer-routes](../objects/api/officer-routes.md)
- Source: [outbox.ts](../../src/lib/webhooks/outbox.ts)
