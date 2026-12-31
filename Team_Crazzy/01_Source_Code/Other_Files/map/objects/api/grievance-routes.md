---
type: object
cluster: api
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Frontend/app/api/v1/grievances/route.ts
description: Public citizen grievance intake, tracking, patching, and AI analysis triggers.
---

# Grievance Routes

Public Next.js Route Handlers under `/api/v1/grievances*` enforcing persist-first creation, Postel ID normalization, redaction on read, and `maxDuration=60` analysis.

## Why this shape

- Splitting `POST /grievances` (DB insert `<2s`) from `POST /grievances/[id]/analyze` (`maxDuration=60`) guarantees No Silent Drops (`ADR-02`).

## Shape

- `POST /api/v1/grievances`: Rate-limited Zod validation + `create_intake` RPC + `x-receipt-token` SHA-256 `receipt_hash` (`receipt.ts`) + optional `Idempotency-Key`.
- `GET /api/v1/grievances/[id]`: Normalizes `"801"` -> `"GRV-00801"`; private fields (`complaint_text`, `summary_en`, `citizen_ack`, `missing_fields`) require matching `x-receipt-token` (`ownsReceipt`) and non-`identity_hiding`.
- `PATCH /api/v1/grievances/[id]`: Requires `ownsReceipt`; editing content/location resets triage fields to `ANALYSIS_PENDING` while preserving `sensitive`/`identity_hiding`.
- `POST /api/v1/grievances/[id]/analyze`: `maxDuration = 60`, rate-limited, requires receipt or officer auth, claims `analysis_claim` lock (`?retry=1` officer-only), schedules `after()` Langfuse flush.

Citations: `Frontend/app/api/v1/grievances/route.ts:20`, `Frontend/app/api/v1/grievances/[id]/route.ts:16`, `Frontend/app/api/v1/grievances/[id]/route.ts:135`, `Frontend/app/api/v1/grievances/[id]/analyze/route.ts:15`, `Backend/lib/auth/receipt.ts:5`, `Backend/lib/http/guards.ts:85`.

## Connected to

- **joins:** [grievance](../domain/grievance.md), [orchestrator](../engines/orchestrator.md), [citizen-flow](../ui/citizen-flow.md)
- **looks-like-but-is-not:** Officer mutations (`/assign`, `/review`, `/unmask`, `/similar`) live under the same URL prefix but require Officer auth ([officer-routes](officer-routes.md)).

## If you change this

- **Hits:** [citizen-flow](../ui/citizen-flow.md), `Backend/lib/auth/receipt.ts`, `Backend/lib/http/guards.ts`, `Backend/lib/schemas/grievance.ts`, `Other_Files/tests/smoke-m2.test.ts`, `Other_Files/tests/verify-m4.test.ts`, `Other_Files/tests/hardening.test.ts`
- **Does not hit:** Officer session cookies

## Surfaces

| Surface | Role |
|---|---|
| Citizen Step 1–3 | Calls `POST`, `POST /analyze`, `PATCH`, `GET` |
| Tests (`smoke-m2`, `verify-m4`) | Invokes handlers directly in-memory |

## See

- Create: [route.ts](../../../../Frontend/app/api/v1/grievances/route.ts)
- Read/Patch: [route.ts](../../../../Frontend/app/api/v1/grievances/%5Bid%5D/route.ts)
- Analyze: [route.ts](../../../../Frontend/app/api/v1/grievances/%5Bid%5D/analyze/route.ts)
- Receipt Auth: [receipt.ts](../../../../Backend/lib/auth/receipt.ts) · Guards: [guards.ts](../../../../Backend/lib/http/guards.ts)
