---
type: process
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
consumes: [../objects/api/officer-routes.md, ../objects/domain/grievance.md]
produces: [../objects/domain/audit-outbox.md]
description: Role-restricted, reason-audited reveal of identity-protected complaints without PII leakage.
---

# sensitive-unmask

Authorised officer supplies an explicit audit reason to reveal an `identity_hiding=true` complaint statement in-session while recording an immutable audit event.

## Input → Movement → Output

An authenticated officer sends `POST /api/v1/grievances/[id]/unmask` with `{ reason }` (min 5 chars) and optional `x-idempotency-key`. The handler writes an `IDENTITY_UNMASKED` row to `action_logs` inside a Langfuse span whose attributes exclude `complaint_text`. The API returns raw `complaint_text` and `audit_id` strictly for in-session UI display.

## Why this shape

- Queue reads and citizen tracking endpoints always redact `identity_hiding=true` text; every reveal must leave an audit trail and never leak raw text to telemetry.

## Steps

1. Enforce `requireOfficerAuth` + `unmaskGrievanceRequestSchema` (`src/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:17`).
2. Check existing `idempotency_key` in `action_logs` if supplied (`src/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:59`).
3. Start Langfuse span with `grievance_id` + `reason` only — never `complaint_text` (`src/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:88`).
4. Insert `IDENTITY_UNMASKED` into `action_logs` and return `complaint_text` + `audit_id` (`src/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:95`).

## If you change this

- **Hits:** [officer-console](../objects/ui/officer-console.md), [grievance-detail-card](../../src/components/officer/grievance-detail-card.tsx), [telemetry](../objects/engines/telemetry.md), `tests/verify-m4.test.ts` (`M4-2`)
- **Does not hit:** `notification_outbox` or public RAG index

## Surfaces

| Surface | Role |
|---|---|
| Officer Sensitive View | Reveals complaint text in session and increments `unmask_events_count` |

## See

- Objects: [officer-routes](../objects/api/officer-routes.md), [audit-outbox](../objects/domain/audit-outbox.md)
- Source: [route.ts](../../src/app/api/v1/grievances/%5Bid%5D/unmask/route.ts)
