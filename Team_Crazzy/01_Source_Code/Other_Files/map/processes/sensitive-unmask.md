---
type: process
status: verified
verified_at: 2026-12-30
git_ref: e7248ab+audit-hardening
consumes: [../objects/api/officer-routes.md, ../objects/domain/grievance.md]
produces: [../objects/domain/audit-outbox.md]
description: Role-restricted, reason-audited reveal of identity-protected complaints without PII leakage.
---

# sensitive-unmask

Authorised officer supplies an explicit audit reason to reveal an `identity_hiding=true` complaint statement in-session while recording an immutable audit event.

## Input → Movement → Output

An authenticated officer sends `POST /api/v1/grievances/[id]/unmask` with `{ reason }` (min 5 chars) and optional `x-idempotency-key`. The handler writes an `IDENTITY_UNMASKED` row to `action_logs` inside a Langfuse span whose attributes exclude `complaint_text`. The API returns `complaint_text` and `audit_id` strictly for in-session UI display. The reveal shows what happened, never who reported it: the citizen's registered name, phone, email and ID numbers are removed (`citizen_safe_text`).

## Why this shape

- Queue reads and citizen tracking endpoints always redact `identity_hiding=true` text; every reveal must leave an audit trail and never leak raw text to telemetry.

## Steps

1. Enforce `requireOfficerAuth` + `unmaskGrievanceRequestSchema` (`Frontend/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:11`).
2. Open Langfuse span `nivaran.officer.identity_unmask` with `grievance_id` + `unmask_reason_length` only — never `complaint_text` (`Frontend/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:40`).
3. Call `reveal_identity` RPC (`Database/supabase/migrations/202612160001_privacy.sql:38`) which locks the row, scopes `idempotency_key` to grievance/actor/reason/revision, writes `IDENTITY_UNMASKED`, and returns `complaint_text` without the citizen's name or contacts (redefined in `Database/supabase/migrations/202612310008_hide_citizen_identity.sql`) + `audit_id` (`Frontend/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:51`).
4. Return `Cache-Control: no-store` response (`Frontend/app/api/v1/grievances/%5Bid%5D/unmask/route.ts:64`).

## If you change this

- **Hits:** [officer-console](../objects/ui/officer-console.md), [grievance-detail-card](../../../Frontend/components/officer/grievance-detail-card.tsx), [telemetry](../objects/engines/telemetry.md), `Other_Files/tests/verify-m4.test.ts` (`M4-2`)
- **Does not hit:** `notification_outbox` or public RAG index

## Surfaces

| Surface | Role |
|---|---|
| Officer Sensitive View | Reveals complaint text in session and increments `unmask_events_count` |

## See

- Objects: [officer-routes](../objects/api/officer-routes.md), [audit-outbox](../objects/domain/audit-outbox.md)
- Source: [route.ts](../../../Frontend/app/api/v1/grievances/%5Bid%5D/unmask/route.ts)
