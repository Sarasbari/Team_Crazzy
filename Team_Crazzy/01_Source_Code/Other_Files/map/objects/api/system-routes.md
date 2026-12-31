---
type: object
cluster: api
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Frontend/app/api/v1/mock-webhook/[mock_webhook_id]/route.ts
description: Native mock webhook receiver, delivery logs, and CSV seed status/re-import routes.
---

# System Routes

Operational and demo infrastructure endpoints powering native mock webhooks, delivery inspection, and CSV seed synchronization.

## Why this shape

- Eliminates external webhook tunnels (`ADR-07`) and exposes verified CSV counts/re-import directly inside the Settings Modal.

## Shape

- `POST /api/v1/mock-webhook/[mock_webhook_id]`: Validates `MOCK-WEBHOOK-D001..D020` and active `x-outbox-lease`, calls `recordMockWebhookDelivery`.
- `GET /api/v1/webhook-deliveries`: Officer-guarded sanitized delivery + outbox log (`?limit=`).
- `GET/POST /api/v1/system/seed-status`: Officer-guarded row count inspection and shared CSV re-import via `Backend/lib/db/seed-loader.ts`.
- `GET /api/v1/system/health`: Public DB readiness probe (`200` ok / `503` degraded).
- `GET/POST /api/v1/system/maintenance`: Cron-secret (`GET`) or officer (`POST`) runner for `reapStuckAnalyses` + `sweepOutboxRetries`.

Citations: `Frontend/app/api/v1/mock-webhook/[mock_webhook_id]/route.ts:8`, `Frontend/app/api/v1/webhook-deliveries/route.ts:8`, `Frontend/app/api/v1/system/seed-status/route.ts:10`, `Frontend/app/api/v1/system/health/route.ts:10`, `Frontend/app/api/v1/system/maintenance/route.ts:92`, `Backend/lib/services/maintenance.ts:17`.

## Connected to

- **joins:** [audit-outbox](../domain/audit-outbox.md), [settings-modal](../ui/settings-modal.md), [csv-seed-sync](../../processes/csv-seed-sync.md)
- **looks-like-but-is-not:** `POST /mock-webhook/[id]` is internal/public receiver (no officer cookie when invoked server-to-server), whereas `GET /webhook-deliveries` requires officer auth.

## If you change this

- **Hits:** [settings-modal](../ui/settings-modal.md), [csv-seed-sync](../../processes/csv-seed-sync.md), `Other_Files/tests/verify-m4.test.ts`, `Other_Files/tests/hardening.test.ts`
- **Does not hit:** Citizen intake or Gemini pipeline

## Surfaces

| Surface | Role |
|---|---|
| `outbox.ts` | Dispatches webhook POSTs to `/api/v1/mock-webhook/[id]` |
| Settings Modal | Reads `webhook-deliveries` and reads/triggers `seed-status` |

## See

- Mock Receiver: [route.ts](../../../../Frontend/app/api/v1/mock-webhook/%5Bmock_webhook_id%5D/route.ts)
- Health & Maintenance: [health](../../../../Frontend/app/api/v1/system/health/route.ts) · [maintenance](../../../../Frontend/app/api/v1/system/maintenance/route.ts) · [service](../../../../Backend/lib/services/maintenance.ts)
- Seed Status: [route.ts](../../../../Frontend/app/api/v1/system/seed-status/route.ts) · [seed-loader.ts](../../../../Backend/lib/db/seed-loader.ts)
